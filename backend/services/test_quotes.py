from datetime import timedelta

import pytest
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, ProviderMembership


@pytest.mark.django_db
def test_customer_accepts_only_the_current_offer(django_user_model, monkeypatch):
    call_command("seed_services")
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    customer = django_user_model.objects.create_user(username="quote-customer")
    member = django_user_model.objects.create_user(username="quote-provider")
    stranger = django_user_model.objects.create_user(username="quote-stranger")
    listing.offers_in_home = True
    listing.save(update_fields=["offers_in_home"])
    ProviderMembership.objects.create(provider=listing.provider, user=member)
    client = APIClient()
    client.force_authenticate(user=customer)
    job = client.post(
        "/api/service-jobs/",
        {
            "zip_code": "94110",
            "category": "Bike cleaning",
            "scope": "Clean the wheels",
            "service_address": "123 Private Street",
        },
        format="json",
    ).json()
    assert "service_address" not in job
    path = f"/api/service-jobs/{job['id']}/offers/"
    client.force_authenticate(user=member)
    matching = client.get("/api/service-jobs/matching/").json()
    assert matching[0]["in_home"] and "service_address" not in matching[0]
    assert matching[0]["listings"] == [{"id": listing.pk, "title": listing.title}]
    day = (timezone.now() + timedelta(days=3)).date().isoformat()
    start = client.get(
        "/api/services/spoke-house-cleaning/availability/",
        {"first": day, "last": day},
    ).json()["starts"][1]
    payload = {
        "listing": listing.pk,
        "price_cents": 5500,
        "scope": "Wheel and frame wash",
        "start": start,
    }
    first = client.put(path, payload, format="json")
    assert first.status_code == 200
    revision = client.put(path, {**payload, "price_cents": 6000}, format="json").json()
    accept = f"{path}{revision['id']}/accept/"
    client.force_authenticate(user=stranger)
    assert client.get(path).json() == []
    assert client.post(accept, {"revision": revision["revision"]}).status_code == 404
    client.force_authenticate(user=customer)
    assert client.post(accept, {"revision": first.json()["revision"]}).status_code == 409
    assert client.post(accept, {"revision": revision["revision"]}).status_code == 200
    assert client.post(accept, {"revision": revision["revision"]}).status_code == 200
    booking = Booking.objects.get(customer=customer)
    assert (booking.buffer_before, booking.buffer_after) == (15, 15)
    assert booking.service_address == "123 Private Street"
    export = f"/api/provider/{listing.provider.slug}/calendar/export/"
    assert client.get(export).status_code == 404
    client.force_authenticate(user=member)
    calendar = client.get(export)
    assert b"BEGIN:VEVENT" in calendar.content
    assert b"123 Private Street" not in calendar.content
    assert calendar["Cache-Control"] == "private, no-store"
    client.force_authenticate(user=customer)
    assert (booking.status, booking.price_cents, booking.scope) == (
        Booking.Status.CONFIRMED,
        6000,
        "Wheel and frame wash",
    )

    from io import StringIO

    payment = f"/api/bookings/{booking.id}/payment/"
    from uuid import uuid4

    decline = {"action": "decline", "key": str(uuid4())}
    assert client.post(payment, decline).status_code == 402
    assert client.post(payment, decline).status_code == 402
    charge = {"action": "charge", "key": str(uuid4())}
    assert client.post(payment, charge).json()["captured_cents"] == 6000
    assert client.post(payment, charge).json()["captured_cents"] == 6000
    refund = {
        "action": "refund",
        "key": str(uuid4()),
        "amount_cents": 1200,
        "reason": "Partial refund for a missed item",
    }
    assert client.post(payment, refund).status_code == 403
    member.is_staff = True
    member.save(update_fields=["is_staff"])
    client.force_authenticate(user=member)
    # Staff status alone is not enough: refunds need the operations role.
    assert client.post(payment, refund).status_code == 403
    member.groups.add(Group.objects.get(name="Marketplace operations"))
    member = type(member).objects.get(pk=member.pk)
    client.force_authenticate(user=member)
    no_reason = {**refund, "key": str(uuid4()), "reason": ""}
    assert client.post(payment, no_reason).status_code == 400
    assert client.post(payment, refund).json()["refunded_cents"] == 1200
    assert client.post(payment, refund).json()["refunded_cents"] == 1200
    payout = {"action": "payout", "key": str(uuid4())}
    assert client.post(payment, payout).status_code == 409
    action = f"/api/bookings/{booking.id}/action/"
    assert client.post(action, {"action": "complete", "version": 1}).status_code == 409
    with monkeypatch.context() as clock:
        clock.setattr(timezone, "now", lambda: booking.end + timedelta(minutes=1))
        assert client.post(action, {"action": "complete", "version": 1}).status_code == 200
    paid = client.post(payment, payout).json()
    # 6000 captured - 1200 refunded = 4800 held; the 10% platform fee is 480.
    assert (paid["platform_fee_cents"], paid["paid_out_cents"]) == (480, 4320)
    assert (
        client.post(
            payment,
            {"action": "refund", "key": str(uuid4()), "amount_cents": 1, "reason": "Late"},
        ).status_code
        == 409
    )
    result = StringIO()
    call_command("reconcile_service_payments", stdout=result)
    assert "Reconciled 1 sandbox payments." in result.getvalue()

    client.force_authenticate(user=customer)
    assert (
        client.put(f"/api/bookings/{booking.id}/review/", {"rating": 5}, format="json").status_code
        == 200
    )
    assert client.get("/api/services/spoke-house-cleaning/reviews/").json()["average"] == 5.0
