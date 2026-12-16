from datetime import timedelta
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Provider, ProviderMembership, StaffCalendar


@pytest.mark.django_db
def test_booking_permissions_calendar_and_conflicting_confirmation(django_user_model):
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    staff = django_user_model.objects.create_user(username="workshop")
    first = django_user_model.objects.create_user(username="customer-one")
    second = django_user_model.objects.create_user(username="customer-two")
    ProviderMembership.objects.create(provider=provider, user=staff)

    client = APIClient()
    client.force_authenticate(user=first)
    date = (timezone.now() + timedelta(days=2)).date().isoformat()
    slots = client.get(
        "/api/services/spoke-house-cleaning/availability/", {"first": date, "last": date}
    )
    assert slots.status_code == 200
    start = slots.json()["starts"][0]
    payload = {"slug": "spoke-house-cleaning", "start": start, "request_key": str(uuid4())}
    assert client.get("/api/provider/spoke-house/calendar/").status_code == 404
    request = client.post("/api/bookings/", payload, format="json")
    assert request.status_code == 201
    one = request.json()["id"]
    assert client.post("/api/bookings/", payload, format="json").json()["id"] == one
    assert (
        client.post(f"/api/bookings/{one}/action/", {"action": "confirm", "version": 1}).status_code
        == 409
    )

    client.force_authenticate(user=second)
    assert (
        client.post(f"/api/bookings/{one}/action/", {"action": "cancel", "version": 1}).status_code
        == 404
    )
    two = client.post(
        "/api/bookings/", {**payload, "request_key": str(uuid4())}, format="json"
    ).json()["id"]

    client.force_authenticate(user=staff)
    assert (
        client.post(f"/api/bookings/{one}/action/", {"action": "confirm", "version": 1}).status_code
        == 200
    )
    assert (
        client.post(f"/api/bookings/{two}/action/", {"action": "confirm", "version": 1}).status_code
        == 409
    )
    assert Booking.objects.filter(status=Booking.Status.CONFIRMED).count() == 1
    calendar = "/api/provider/spoke-house/calendar/"
    closing = client.put(calendar, {"key": date, "version": 1, "windows": []}, format="json")
    assert closing.status_code == 409
    assert closing.json()["code"] == "affects_appointments"
    assert closing.json()["details"] == {"bookings": [one]}
    closed_day = {"key": date, "version": 1, "windows": [], "keep_affected": True}
    assert client.put(calendar, closed_day, format="json").status_code == 200
    stale = client.put(calendar, closed_day, format="json")
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_version"
    assert (
        client.get(
            "/api/services/spoke-house-cleaning/availability/", {"first": date, "last": date}
        ).json()["starts"]
        == []
    )
    assert Booking.objects.get(pk=one).status == Booking.Status.CONFIRMED


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("staff_count", [0, 2])
def test_concurrent_confirmations_share_provider_capacity(django_user_model, staff_count):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    if connection.vendor != "postgresql":
        pytest.skip("PostgreSQL row locking required")
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    member = django_user_model.objects.create_user(username="concurrent-workshop")
    ProviderMembership.objects.create(provider=provider, user=member)
    for index in range(staff_count):
        worker = django_user_model.objects.create_user(username=f"assigned-worker-{index}")
        membership = ProviderMembership.objects.create(provider=provider, user=worker)
        StaffCalendar.objects.create(provider=provider, membership=membership)
    client = APIClient()
    date = (timezone.now() + timedelta(days=2)).date().isoformat()
    start = client.get(
        "/api/services/spoke-house-cleaning/availability/", {"first": date, "last": date}
    ).json()["starts"][0]
    ids = []
    for index in range(3):
        client.force_authenticate(
            user=django_user_model.objects.create_user(username=f"overlap-{index}")
        )
        result = client.post(
            "/api/bookings/",
            {"slug": "spoke-house-cleaning", "start": start, "request_key": str(uuid4())},
            format="json",
        )
        assert result.status_code == 201
        ids.append(result.json()["id"])

    barrier = Barrier(3, timeout=5)

    def confirm(booking_id):
        try:
            request = APIClient()
            request.force_authenticate(user=member)
            barrier.wait()
            return request.post(
                f"/api/bookings/{booking_id}/action/", {"action": "confirm", "version": 1}
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=3) as executor:
        capacity = staff_count or 1
        assert sorted(executor.map(confirm, ids)) == [200] * capacity + [409] * (3 - capacity)
    confirmed = Booking.objects.filter(status=Booking.Status.CONFIRMED)
    assert confirmed.count() == capacity
    if staff_count:
        assert (
            confirmed.exclude(staff_calendar=None).values("staff_calendar").distinct().count()
            == capacity
        )
