from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connection, connections
from rest_framework.test import APIClient

from cart.models import Cart
from items.models import Category, items


@pytest.fixture
def concurrent_product(transactional_db):
    if connection.vendor != "postgresql":
        pytest.skip("Requires PostgreSQL row locking")
    category = Category.objects.create(name="Phones", slug="phones")
    return items.objects.create(name="Phone", category=category, price="10.00", amount_in_stock=3)


def run_parallel(action):
    barrier = Barrier(2)

    def run(index):
        try:
            client = APIClient()
            barrier.wait(timeout=10)
            return action(client, index)
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(run, range(2)))


def test_simultaneous_guest_cart_adds_preserve_both_quantities(concurrent_product):
    cart = Cart.objects.create()
    product_id = concurrent_product.pk

    def add(client, index):
        return client.post(
            "/api/cart/lines/",
            {"item_id": product_id, "quantity": 1},
            format="json",
            HTTP_X_CART_TOKEN=str(cart.token),
        )

    responses = run_parallel(add)
    assert [response.status_code for response in responses] == [200, 200]
    assert cart.items.get(item_id=product_id).quantity == 2


def test_simultaneous_reviews_preserve_aggregate(concurrent_product, django_user_model):
    users = [
        django_user_model.objects.create_user(username=f"reviewer-{index}") for index in range(2)
    ]
    endpoint = f"/api/items/{concurrent_product.slug}/reviews/"

    def review(client, index):
        client.force_authenticate(users[index])
        return client.post(
            endpoint,
            {"rating": 2 + 2 * index, "title": "Review", "body": "Test review"},
            format="json",
        )

    responses = run_parallel(review)
    assert [response.status_code for response in responses] == [201, 201]
    concurrent_product.refresh_from_db()
    assert concurrent_product.total_reviews == 2
    assert str(concurrent_product.review_avg) == "3.00"
