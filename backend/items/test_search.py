import pytest
from django.db import connection
from rest_framework.test import APIClient

from .models import Brand, Category, items


@pytest.mark.django_db
def test_postgres_ranks_terms_and_recovers_typos():
    if connection.vendor != "postgresql":
        pytest.skip("Requires PostgreSQL full-text search")

    category = Category.objects.create(name="Electronics", slug="electronics")
    brand = Brand.objects.create(name="Apple", slug="apple")
    for name in ("Apple Watch", "MacBook Air", "Desk Charger"):
        items.objects.create(name=name, category=category, brand=brand, price="99.00")

    client = APIClient()
    exact = client.get("/api/items/", {"q": "apple watch", "sort": "relevance"})
    assert exact.status_code == 200
    assert exact.json()["results"][0]["name"] == "Apple Watch"
    typo = client.get("/api/items/", {"q": "macbok", "sort": "relevance"})
    assert typo.status_code == 200
    assert typo.json()["results"][0]["name"] == "MacBook Air"
    facets = client.get("/api/items/facets/", {"q": "macbok", "sort": "relevance"})
    assert facets.status_code == 200
    assert facets.json()["total"] == 1
