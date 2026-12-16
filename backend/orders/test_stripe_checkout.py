import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from cart.models import Cart, CartItem
from items.models import Category, items

from .models import Order


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("event_status", "order_status", "stock", "sales"),
    [
        ("succeeded", Order.Status.PAID, 1, 1),
        ("canceled", Order.Status.CANCELLED, 2, 0),
    ],
)
def test_stripe_reservation_and_webhook(
    settings,
    monkeypatch,
    django_user_model,
    event_status,
    order_status,
    stock,
    sales,
):
    settings.PAYMENTS_PROVIDER = "stripe"
    settings.STRIPE_SECRET_KEY = "sk_test_local_fixture"
    settings.STRIPE_PUBLISHABLE_KEY = "pk_test_local_fixture"
    settings.STRIPE_WEBHOOK_SECRET = "whsec_local_fixture"
    buyer = django_user_model.objects.create_user(username="stripe-buyer")
    category = Category.objects.create(slug="test", name="Test")
    product = items.objects.create(
        name="Test phone",
        category=category,
        price="99.00",
        amount_in_stock=2,
    )
    CartItem.objects.create(cart=Cart.objects.create(user=buyer), item=product, quantity=1)

    intents = Mock()
    intent = SimpleNamespace(
        id="pi_fixture", client_secret="pi_fixture_secret_test", livemode=False
    )
    intents.create.return_value = intent
    intents.retrieve.return_value = intent
    monkeypatch.setattr(
        "orders.stripe_checkout.stripe.StripeClient",
        lambda key: SimpleNamespace(v1=SimpleNamespace(payment_intents=intents)),
    )

    client = APIClient()
    client.force_authenticate(buyer)
    checkout = {
        "email": "buyer@example.com",
        "shipping_address": {
            "full_name": "Test Buyer",
            "line1": "1 Main St",
            "city": "Austin",
            "region": "TX",
            "postal_code": "78701",
            "country": "US",
        },
    }
    headers = {"HTTP_IDEMPOTENCY_KEY": str(uuid4())}
    response = client.post("/api/payments/stripe/intent/", checkout, format="json", **headers)
    assert response.status_code == 201, response.json()
    assert response.json()["order"]["status"] == Order.Status.PENDING
    order_number = response.json()["order"]["number"]
    assert response.headers["Cache-Control"] == "private, no-store"
    assert intents.create.call_args.args[0]["amount"] == 11691

    retry = client.post("/api/payments/stripe/intent/", checkout, format="json", **headers)
    assert retry.status_code == 200
    assert retry.json()["order"]["number"] == order_number
    intents.create.assert_called_once()
    resumed = client.get(f"/api/payments/stripe/intent/{order_number}/")
    assert resumed.status_code == 200
    client.force_authenticate(django_user_model.objects.create_user(username="stranger"))
    assert client.get(f"/api/payments/stripe/intent/{order_number}/").status_code == 404

    product.refresh_from_db()
    assert product.amount_in_stock == 1
    assert product.sales_count == 0

    client.force_authenticate(user=None)
    event = json.dumps(
        {
            "object": "event",
            "id": "evt_fixture",
            "livemode": False,
            "type": f"payment_intent.{event_status}",
            "data": {
                "object": {
                    "object": "payment_intent",
                    "id": intent.id,
                    "status": event_status,
                    "livemode": False,
                    "amount_received": 11691,
                    "currency": "usd",
                }
            },
        }
    )
    timestamp = int(time.time())
    digest = hmac.new(
        settings.STRIPE_WEBHOOK_SECRET.encode(),
        f"{timestamp}.{event}".encode(),
        hashlib.sha256,
    ).hexdigest()
    endpoint = "/api/payments/stripe/webhook/"
    assert client.post(endpoint, event, content_type="application/json").status_code == 400
    for _ in range(2):
        delivered = client.post(
            endpoint,
            event,
            content_type="application/json",
            HTTP_STRIPE_SIGNATURE=f"t={timestamp},v1={digest}",
        )
        assert delivered.status_code == 204
    assert Order.objects.get(number=order_number).status == order_status
    product.refresh_from_db()
    assert product.amount_in_stock == stock
    assert product.sales_count == sales
