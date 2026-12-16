from datetime import date
from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from items.models import Brand, Category, items


@pytest.fixture
def product(db):
    return items.objects.create(
        name="Test phone",
        price="89.99",
        amount_in_stock=3,
        brand=Brand.objects.create(name="Test", slug="test"),
        category=Category.objects.create(name="Phones", slug="phones"),
    )


def checkout_payload():
    return {
        "email": "buyer@example.com",
        "shipping_address": {
            "full_name": "Demo User",
            "line1": "1 Main St",
            "city": "Austin",
            "region": "TX",
            "postal_code": "78701",
            "country": "US",
        },
        "payment": {
            "card_number": "4242424242424242",
            "exp_month": 12,
            "exp_year": date.today().year + 1,
            "cvc": "123",
            "name_on_card": "Demo User",
        },
    }


def test_checkout_merges_guest_cart_and_places_one_order(product, django_user_model):
    client = APIClient()
    entry = {"item_id": product.pk, "quantity": 2}
    added = client.post("/api/cart/lines/", entry, format="json")
    assert added.status_code == 200
    token = added.json()["token"]

    stock_error = client.post("/api/cart/lines/", entry, format="json", HTTP_X_CART_TOKEN=token)
    assert stock_error.status_code == 400
    assert stock_error.json()["details"] == {"available": 3}

    buyer = django_user_model.objects.create_user(username="buyer")
    client.force_authenticate(buyer)
    merged = client.post("/api/cart/merge/", {"token": token}, format="json")
    assert merged.status_code == 200
    assert merged.json()["item_count"] == 2
    assert merged.json()["token"] is None
    assert client.get("/api/orders/quote/").json()["total"] == "194.38"

    data = checkout_payload()
    data["payment"]["card_number"] = "4000000000000002"
    headers = {"HTTP_IDEMPOTENCY_KEY": str(uuid4())}
    declined = client.post("/api/orders/", data, format="json", **headers)
    assert declined.status_code == 400
    assert declined.json()["code"] == "card_declined"
    data["payment"]["card_number"] = "4242424242424242"
    accepted = client.post("/api/orders/", data, format="json", **headers)
    assert accepted.status_code == 201, accepted.json()
    order = accepted.json()
    assert order["payment"] == {"brand": "visa", "last4": "4242"}
    assert order["total"] == "194.38"
    retry = client.post("/api/orders/", data, format="json", **headers)
    assert retry.status_code == 200
    assert retry.json()["number"] == order["number"]
    assert client.get("/api/cart/").json()["item_count"] == 0
    product.refresh_from_db()
    assert product.amount_in_stock == 1
    stranger = django_user_model.objects.create_user(username="stranger")
    client.force_authenticate(stranger)
    assert client.get(f"/api/orders/{order['number']}/").status_code == 404


def test_catalog_and_review_flow(product, django_user_model):
    client = APIClient()
    assert client.get("/api/items/?category=phones").json()["count"] == 1
    assert client.get("/api/items/facets/?brand=other").json()["brands"][0]["count"] == 1
    assert client.get("/api/categories/").json()[0]["item_count"] == 1
    assert client.get("/api/brands/").json()[0]["slug"] == "test"
    assert client.get("/api/items/?sort=invalid").status_code == 400

    buyer = django_user_model.objects.create_user(username="buyer", first_name="Demo")
    client.force_authenticate(buyer)
    endpoint = f"/api/items/{product.slug}/reviews/"
    payload = {"rating": 4, "title": "Good", "body": "Works well."}
    review = client.post(endpoint, payload, format="json")
    assert review.status_code == 201, review.json()
    assert client.post(endpoint, payload, format="json").status_code == 409
    assert client.get(f"{endpoint}summary/").json()["rating_avg"] == "4.00"
    assert client.delete(f"/api/reviews/{review.json()['id']}/").status_code == 204
    assert client.get(f"{endpoint}summary/").json()["review_count"] == 0


@pytest.mark.django_db(transaction=True)
def test_concurrent_checkout_sells_last_unit_once(django_user_model):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    from cart.models import Cart, CartItem
    from orders.models import Order

    if connection.vendor != "postgresql":
        pytest.skip("Requires PostgreSQL row locks")

    product = items.objects.create(
        name="Last phone",
        price="89.99",
        amount_in_stock=1,
        category=Category.objects.create(name="Phones", slug="phones"),
    )
    buyers = [django_user_model.objects.create_user(username=f"buyer-{i}") for i in range(2)]
    for buyer in buyers:
        CartItem.objects.create(cart=Cart.objects.create(user=buyer), item=product, quantity=1)

    barrier = Barrier(len(buyers))

    def checkout(buyer):
        try:
            client = APIClient()
            client.force_authenticate(buyer)
            barrier.wait(timeout=10)
            return client.post(
                "/api/orders/", checkout_payload(), format="json", HTTP_IDEMPOTENCY_KEY=str(uuid4())
            )
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=len(buyers)) as pool:
        responses = list(pool.map(checkout, buyers))
    assert sorted(response.status_code for response in responses) == [201, 400]
    declined = next(response for response in responses if response.status_code == 400)
    assert declined.json()["code"] == "insufficient_stock"
    assert Order.objects.count() == 1
    product.refresh_from_db()
    assert product.amount_in_stock == 0
    assert product.sales_count == 1
