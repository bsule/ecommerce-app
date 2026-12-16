import pytest
from rest_framework.test import APIClient

from .models import Brand, Category, items


@pytest.fixture
def catalog_example(db):
    mobile = Category.objects.create(name="Mobile", slug="mobile")
    phones = Category.objects.create(name="Phones", slug="phones", parent=mobile)
    apple = Brand.objects.create(name="Apple", slug="apple")
    samsung = Brand.objects.create(name="Samsung", slug="samsung")
    iphone = items.objects.create(
        name="iPhone",
        category=phones,
        brand=apple,
        price="599.00",
        compare_at_price="699.00",
        amount_in_stock=3,
        is_featured=True,
        review_avg="4.80",
        sales_count=2,
    )
    galaxy = items.objects.create(
        name="Galaxy",
        category=phones,
        brand=samsung,
        price="399.00",
        sales_count=7,
        review_avg="4.20",
    )
    items.objects.create(
        name="Hidden", category=phones, brand=apple, price="99.00", is_active=False
    )
    return iphone, galaxy


def test_public_catalog_filters_order_and_pagination(
    catalog_example, django_assert_max_num_queries
):
    iphone, galaxy = catalog_example
    client = APIClient()
    with django_assert_max_num_queries(3):
        assert client.get("/api/items/").json()["count"] == 2

    filtered = client.get(
        "/api/items/",
        {
            "category": "mobile",
            "brand": "apple",
            "on_sale": True,
            "min_price": "500",
            "max_price": "650",
            "min_rating": 4,
            "in_stock": True,
            "new": True,
            "featured": True,
        },
    )
    assert [row["id"] for row in filtered.json()["results"]] == [iphone.pk]
    for sort, first in {
        "price_asc": galaxy,
        "price_desc": iphone,
        "discount": iphone,
        "best_selling": galaxy,
        "rating": iphone,
        "newest": galaxy,
        "featured": iphone,
    }.items():
        result = client.get("/api/items/", {"sort": sort, "page_size": 100})
        assert result.json()["results"][0]["id"] == first.pk
        assert result.json()["page_size"] == 48

    ordering = client.get("/api/items/", {"ids": f"{galaxy.pk},{iphone.pk}"})
    assert [row["id"] for row in ordering.json()["results"]] == [galaxy.pk, iphone.pk]
    assert client.get("/api/items/", {"ids": ",".join(map(str, range(1, 10)))}).status_code == 400
    assert client.get("/api/items/", {"page": 999}).status_code == 404
    assert client.get("/api/items/", {"sort": "invalid"}).json()["code"] == "validation_error"


def test_catalog_facets_and_related_exclude_their_own_filters(catalog_example):
    iphone, galaxy = catalog_example
    client = APIClient()
    facets = client.get("/api/items/facets/", {"brand": "apple", "min_price": "500"}).json()
    assert facets["total"] == 1
    assert facets["price"] == {"min": "599.00", "max": "599.00"}
    both_brands = client.get("/api/items/facets/", {"brand": "apple"}).json()["brands"]
    assert {entry["slug"] for entry in both_brands} == {"apple", "samsung"}
    tree = client.get("/api/categories/").json()
    assert tree[0]["item_count"] == tree[0]["children"][0]["item_count"] == 2
    related = client.get(f"/api/items/{iphone.slug}/related/").json()
    assert [row["id"] for row in related] == [galaxy.pk]
    assert client.get("/api/items/hidden/").json()["code"] == "item_not_found"


def test_staff_can_create_update_and_soft_delete(catalog_example, django_user_model):
    client = APIClient()
    data = {"name": "Demo product", "brand": "apple", "category": "phones", "price": "49.99"}
    assert client.post("/api/items/", data, format="json").status_code == 401
    staff = django_user_model.objects.create_user(username="catalog-staff", is_staff=True)
    client.force_authenticate(staff)
    created = client.post("/api/items/", data, format="json")
    assert created.status_code == 201, created.json()
    slug = created.json()["slug"]
    endpoint = f"/api/items/{slug}/"
    assert client.patch(endpoint, {"stock": 7}, format="json").json()["stock"] == 7
    assert client.patch(endpoint, {"compare_at_price": "19.00"}, format="json").status_code == 400
    assert client.delete(endpoint).status_code == 204
    assert client.get(endpoint).status_code == 404
    assert items.objects.filter(slug=slug, is_active=False).exists()
