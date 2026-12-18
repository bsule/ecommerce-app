import hashlib
import hmac
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, ServicePayment, ServicePaymentEvent


@pytest.mark.django_db
def test_test_checkout_signed_settlement_is_idempotent(settings, monkeypatch, django_user_model):
    call_command("seed_services")
    customer = django_user_model.objects.create_user(username="stripe-service")
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    start = timezone.now() + timedelta(days=2)
    booking = Booking.objects.create(
        provider=listing.provider,
        listing=listing,
        customer=customer,
        start=start,
        requested_start=start,
        end=start + timedelta(hours=1),
        occupied_start=start,
        occupied_end=start + timedelta(hours=1),
        deadline=start,
        status=Booking.Status.CONFIRMED,
        title=listing.title,
        scope=listing.scope,
        price_cents=4500,
        duration_minutes=60,
        buffer_before=0,
        buffer_after=0,
        request_key=uuid4(),
    )
    sessions = Mock()
    sessions.create.return_value = SimpleNamespace(
        id="cs_test_example", livemode=False, url="https://checkout.stripe.com/test"
    )
    monkeypatch.setattr(
        "services.stripe_checkout.stripe.StripeClient",
        Mock(
            return_value=SimpleNamespace(
                v1=SimpleNamespace(checkout=SimpleNamespace(sessions=sessions))
            )
        ),
    )
    settings.SERVICE_STRIPE_TEST_KEY = "sk_live_forbidden"
    settings.SERVICE_STRIPE_WEBHOOK_SECRET = "whsec_local_fixture"
    client = APIClient()
    client.force_authenticate(user=customer)
    path = f"/api/bookings/{booking.pk}/stripe-checkout/"
    assert client.post(path).status_code == 503
    sessions.create.assert_not_called()
    settings.SERVICE_STRIPE_TEST_KEY = "sk_test_fixture"
    assert client.post(path).json()["url"] == "https://checkout.stripe.com/test"
    assert ServicePayment.objects.get().captured_cents == 0

    hook = "/api/services/stripe-webhook/"
    event = {
        "id": "evt_fixture",
        "object": "event",
        "type": "checkout.session.completed",
        "livemode": False,
        "data": {
            "object": {
                "object": "checkout.session",
                "id": "cs_test_example",
                "livemode": False,
                "amount_total": 4500,
                "currency": "usd",
                "payment_status": "paid",
                "payment_intent": "pi_test_example",
            }
        },
    }
    timestamp = int(timezone.now().timestamp())
    payload = json.dumps(event)
    signature = hmac.new(
        settings.SERVICE_STRIPE_WEBHOOK_SECRET.encode(),
        f"{timestamp}.{payload}".encode(),
        hashlib.sha256,
    ).hexdigest()
    assert client.post(hook, payload, content_type="application/json").status_code == 400
    for _ in range(2):
        assert (
            client.post(
                hook,
                payload,
                content_type="application/json",
                HTTP_STRIPE_SIGNATURE=f"t={timestamp},v1={signature}",
            ).status_code
            == 204
        )
    assert ServicePayment.objects.get().captured_cents == 4500
    assert ServicePaymentEvent.objects.filter(action="charge").count() == 1

    refunds = Mock()
    refund = SimpleNamespace(
        id="re_test_service",
        livemode=False,
        currency="usd",
        amount=1200,
        payment_intent="pi_test_example",
        status="pending",
        metadata={},
    )
    staff = django_user_model.objects.create_user(username="stripe-refund-staff", is_staff=True)
    staff.groups.add(Group.objects.get(name="Marketplace operations"))
    refund_key = str(uuid4())
    refund.metadata["localstead_refund"] = refund_key
    refunds.create.return_value = refund
    refunds.retrieve.return_value = refund
    monkeypatch.setattr(
        "services.stripe_refunds.test_client", lambda: SimpleNamespace(refunds=refunds)
    )
    refund_path = f"/api/bookings/{booking.pk}/stripe-refund/"
    body = {"key": refund_key, "amount_cents": 1200, "reason": "Customer goodwill"}
    assert client.post(refund_path, body).status_code == 403
    client.force_authenticate(user=staff)
    assert client.post(refund_path, body).json()["status"] == "pending"
    assert ServicePayment.objects.get().refunded_cents == 0
    other = {"key": str(uuid4()), "amount_cents": 100, "reason": "Second refund"}
    assert client.post(refund_path, other).status_code == 409
    refund.status = "succeeded"
    assert client.post(refund_path, body).json()["status"] == "succeeded"
    assert client.post(refund_path, body).json()["status"] == "succeeded"
    refunds.create.assert_called_once()
    assert ServicePayment.objects.get().refunded_cents == 1200
    assert ServicePaymentEvent.objects.filter(action="refund").count() == 1

    from services.models import ProviderMembership

    ProviderMembership.objects.create(provider=listing.provider, user=staff, role="owner")
    remote = SimpleNamespace(
        id="acct_test_fixture",
        details_submitted=True,
        capabilities=SimpleNamespace(transfers="active"),
    )
    connect = Mock()
    connect.accounts.create.return_value = remote
    connect.accounts.retrieve.return_value = remote
    connect.account_links.create.return_value = SimpleNamespace(
        url="https://connect.stripe.com/test"
    )
    connect.payment_intents.retrieve.return_value = SimpleNamespace(
        livemode=False, latest_charge="ch_test_fixture"
    )
    connect.transfers.create.return_value = SimpleNamespace(
        id="tr_test_fixture",
        livemode=False,
        amount=2970,
        currency="usd",
        destination=remote.id,
    )
    monkeypatch.setattr("services.stripe_connect.test_client", lambda: connect)
    connect_path = "/api/provider/spoke-house/stripe-connect/"
    client.force_authenticate(user=customer)
    assert client.post(connect_path).status_code == 404
    client.force_authenticate(user=staff)
    assert client.post(connect_path).json()["url"] == "https://connect.stripe.com/test"
    assert client.post(connect_path).status_code == 200
    connect.accounts.create.assert_called_once()
    assert client.get(connect_path).json()["transfers_ready"] is True

    transfer_path = f"/api/bookings/{booking.pk}/stripe-transfer/"
    assert client.post(transfer_path).status_code == 409
    booking.status = Booking.Status.COMPLETED
    booking.save(update_fields=["status"])
    # A processor failure leaves the money held, marks the payout failed and can be retried.
    import stripe

    success = connect.transfers.create.return_value
    connect.transfers.create.side_effect = stripe.APIConnectionError("network down")
    assert client.post(transfer_path).status_code == 503
    failed = ServicePayment.objects.get()
    assert failed.payout_status == ServicePayment.PayoutStatus.FAILED
    assert failed.payout_failure
    assert failed.paid_out_cents == 0
    assert failed.stripe_transfer_pending_cents == 2970
    assert not ServicePaymentEvent.objects.filter(action="payout").exists()
    connect.transfers.create.side_effect = None
    connect.transfers.create.return_value = success
    connect.transfers.create.reset_mock()
    # 4500 - 1200 refunded = 3300 held; the provider receives it minus the 330 fee.
    assert client.post(transfer_path).json()["paid_out_cents"] == 2970
    assert ServicePayment.objects.get().payout_status == ServicePayment.PayoutStatus.PAID
    assert client.post(transfer_path).json()["paid_out_cents"] == 2970
    connect.transfers.create.assert_called_once()
    assert ServicePaymentEvent.objects.filter(action="payout").count() == 1
