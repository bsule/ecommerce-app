import pytest
from rest_framework.test import APIClient

from items.models import Category, items


@pytest.mark.django_db
def test_staff_product_permissions_and_update(django_user_model):
    product = items.objects.create(
        name="Keyboard",
        price="19.00",
        category=Category.objects.create(slug="keys", name="Keyboards"),
    )
    listing = "/api/admin/products/"
    endpoint = f"{listing}{product.pk}/"
    client = APIClient()
    assert client.get(listing).status_code == 401
    ordinary = django_user_model.objects.create_user(username="buyer")
    client.force_authenticate(ordinary)
    assert client.get(listing).status_code == 403
    assert client.patch(endpoint, {"stock": 10}, format="json").status_code == 403
    assert client.patch("/api/users/me/", {"is_staff": True}, format="json").status_code == 200
    ordinary.refresh_from_db()
    assert ordinary.is_staff is False

    staff = django_user_model.objects.create_user(username="staff", is_staff=True)
    client.force_authenticate(staff)
    assert client.get("/api/admin/stats/").json()["revenue"] == "0.00"
    assert client.get(listing).json()["results"][0]["name"] == "Keyboard"
    updated = client.patch(
        endpoint, {"stock": 10, "price": "14.50", "is_active": False}, format="json"
    )
    assert updated.status_code == 200, updated.json()
    assert updated.json()["stock"] == 10
    product.refresh_from_db()
    assert product.is_active is False

    activated = client.patch(
        f"{listing}visibility/", {"ids": [product.pk], "is_active": True}, format="json"
    )
    assert activated.json() == {"updated": 1}
    product.refresh_from_db()
    assert product.is_active is True
