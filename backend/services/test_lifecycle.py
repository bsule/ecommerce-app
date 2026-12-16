from datetime import UTC, date, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import (
    Booking,
    CalendarDay,
    Listing,
    Provider,
    ProviderMembership,
    ServicePayment,
)

PACIFIC = ZoneInfo("America/Los_Angeles")
LISTING = "spoke-house-cleaning"


@pytest.fixture
def clock(monkeypatch):
    """A controllable clock. ``clock.set(dt)`` freezes ``timezone.now()``."""

    class Clock:
        def set(self, instant):
            monkeypatch.setattr(timezone, "now", lambda: instant)

    return Clock()


@pytest.fixture
def pilot(django_user_model):
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    owner = django_user_model.objects.create_user(username="lifecycle-owner")
    ProviderMembership.objects.create(
        provider=provider, user=owner, role=ProviderMembership.Role.OWNER
    )
    return provider, owner


def as_user(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def starts_on(client, day, slug=LISTING):
    response = client.get(
        f"/api/services/{slug}/availability/", {"first": day.isoformat(), "last": day.isoformat()}
    )
    assert response.status_code == 200, response.json()
    return response.json()["starts"]


def request_booking(client, start, slug=LISTING, notes=""):
    response = client.post(
        "/api/bookings/",
        {"slug": slug, "start": start, "request_key": str(uuid4()), "notes": notes},
        format="json",
    )
    assert response.status_code == 201, response.json()
    return response.json()


def act(client, booking, action, **extra):
    return client.post(
        f"/api/bookings/{booking['id']}/action/",
        {"action": action, "version": booking["version"], **extra},
        format="json",
    )


def local(start):
    return datetime.fromisoformat(start).astimezone(PACIFIC)


@pytest.mark.django_db
def test_spring_forward_skips_missing_local_times(pilot, clock):
    provider, _ = pilot
    clock.set(datetime(2027, 3, 10, 12, tzinfo=UTC))
    day = date(2027, 3, 14)
    CalendarDay.objects.create(provider=provider, key=day.isoformat(), windows=[[60, 240]])
    Listing.objects.filter(slug=LISTING).update(duration_minutes=30)

    starts = starts_on(APIClient(), day)

    assert [local(start).strftime("%H:%M %Z") for start in starts] == [
        "01:00 PST",
        "01:15 PST",
        "01:30 PST",
        "01:45 PST",
        "03:00 PDT",
        "03:15 PDT",
        "03:30 PDT",
    ]


@pytest.mark.django_db
def test_fall_back_offers_repeated_local_times_as_distinct_instants(pilot, clock):
    provider, _ = pilot
    clock.set(datetime(2027, 11, 3, 12, tzinfo=UTC))
    day = date(2027, 11, 7)
    CalendarDay.objects.create(provider=provider, key=day.isoformat(), windows=[[60, 180]])
    Listing.objects.filter(slug=LISTING).update(duration_minutes=30)

    starts = starts_on(APIClient(), day)

    labels = [local(start).strftime("%H:%M %Z") for start in starts]
    assert labels == [
        "01:00 PDT",
        "01:15 PDT",
        "01:30 PDT",
        "01:45 PDT",
        "01:00 PST",
        "01:15 PST",
        "01:30 PST",
        "01:45 PST",
        "02:00 PST",
        "02:15 PST",
        "02:30 PST",
    ]
    assert len(set(starts)) == len(starts)
    # The same wall-clock time can be booked twice, once in each offset.
    customer = APIClient()
    customer.force_authenticate(user=type(pilot[1]).objects.create_user(username="fall-back"))
    first = request_booking(customer, starts[0])
    second = request_booking(customer, starts[4])
    assert first["start"] != second["start"]


@pytest.mark.django_db
def test_availability_rejects_more_than_31_dates(pilot):
    first = timezone.now().date() + timedelta(days=1)
    client = APIClient()
    too_long = client.get(
        f"/api/services/{LISTING}/availability/",
        {"first": first.isoformat(), "last": (first + timedelta(days=31)).isoformat()},
    )
    assert too_long.status_code == 400
    allowed = client.get(
        f"/api/services/{LISTING}/availability/",
        {"first": first.isoformat(), "last": (first + timedelta(days=30)).isoformat()},
    )
    assert allowed.status_code == 200


@pytest.mark.django_db
def test_failed_reschedule_keeps_the_original_reservation(pilot, django_user_model):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="alice"))
    bob = as_user(django_user_model.objects.create_user(username="bob"))
    day = timezone.now().date() + timedelta(days=2)
    starts = starts_on(alice, day)
    original, alternate = starts[0], starts[8]

    booking = request_booking(alice, original)
    assert booking["allowed_actions"] == ["cancel"]
    booking = act(provider_client, booking, "confirm").json()
    assert booking["status"] == "confirmed"
    proposal = act(provider_client, booking, "propose", start=alternate)
    assert proposal.status_code == 200
    booking = proposal.json()
    assert booking["proposed_start"] is not None

    # Pending proposals don't hold the slot, so someone else can take it first.
    competitor = request_booking(bob, alternate)
    assert act(provider_client, competitor, "confirm").status_code == 200

    customer_view = alice.get("/api/bookings/").json()[0]
    assert set(customer_view["allowed_actions"]) == {"cancel", "accept", "reject"}
    failed = act(alice, customer_view, "accept")
    assert failed.status_code == 409
    assert failed.json()["code"] == "slot_unavailable"
    kept = Booking.objects.get(pk=booking["id"])
    assert kept.status == Booking.Status.CONFIRMED
    assert kept.start.isoformat().replace("+00:00", "Z") == original.replace("+00:00", "Z")
    assert kept.proposed_start is not None
    assert kept.version == customer_view["version"]

    rejected = act(alice, customer_view, "reject")
    assert rejected.status_code == 200
    assert rejected.json()["proposed_start"] is None
    assert rejected.json()["status"] == "confirmed"


@pytest.mark.django_db
def test_successful_reschedule_moves_the_reservation(pilot, django_user_model):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="mover"))
    day = timezone.now().date() + timedelta(days=2)
    starts = starts_on(alice, day)
    booking = act(provider_client, request_booking(alice, starts[0]), "confirm").json()
    booking = act(provider_client, booking, "propose", start=starts[8]).json()
    moved = act(alice, booking, "accept")
    assert moved.status_code == 200
    assert moved.json()["status"] == "confirmed"
    assert datetime.fromisoformat(moved.json()["start"]) == datetime.fromisoformat(starts[8])
    # The old time is free again and the new one is taken.
    remaining = starts_on(alice, day)
    assert starts[0] in remaining
    assert starts[8] not in remaining


@pytest.mark.django_db
def test_action_keys_make_retries_safe(pilot, django_user_model):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="retrier"))
    day = timezone.now().date() + timedelta(days=2)
    booking = request_booking(alice, starts_on(alice, day)[0])
    key = str(uuid4())

    first = act(provider_client, booking, "confirm", key=key)
    retry = act(provider_client, booking, "confirm", key=key)
    assert first.status_code == retry.status_code == 200
    assert retry.json()["version"] == first.json()["version"] == 2
    assert Booking.objects.get(pk=booking["id"]).events.filter(action="confirm").count() == 1

    reused = act(provider_client, first.json(), "complete", key=key)
    assert reused.status_code == 409
    assert reused.json()["code"] == "idempotency_conflict"


@pytest.mark.django_db
def test_cancellation_cutoff_and_provider_reason(pilot, django_user_model):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="late-canceller"))
    day = timezone.now().date() + timedelta(days=2)
    booking = act(
        provider_client, request_booking(alice, starts_on(alice, day)[0]), "confirm"
    ).json()
    assert booking["cancellation_hours"] == 12

    Booking.objects.filter(pk=booking["id"]).update(cancellation_hours=96)
    view = alice.get("/api/bookings/").json()[0]
    assert "cancel" not in view["allowed_actions"]
    late = act(alice, view, "cancel")
    assert late.status_code == 409
    assert late.json()["code"] == "invalid_state"

    no_reason = act(provider_client, view, "cancel")
    assert no_reason.status_code == 400
    cancelled = act(provider_client, view, "cancel", reason="provider_unavailable")
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"


@pytest.mark.django_db
def test_completion_and_expiry_follow_the_clock(pilot, django_user_model, clock):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="clocked"))
    day = timezone.now().date() + timedelta(days=2)
    starts = starts_on(alice, day)
    confirmed = act(provider_client, request_booking(alice, starts[0]), "confirm").json()
    pending = request_booking(alice, starts[8])

    early = act(provider_client, confirmed, "complete")
    assert early.status_code == 409

    clock.set(datetime.fromisoformat(confirmed["end"]) + timedelta(minutes=1))
    # Expired requests can no longer be confirmed, even before the expiry job runs.
    assert act(provider_client, pending, "confirm").status_code == 409
    done = act(provider_client, confirmed, "complete")
    assert done.status_code == 200
    assert done.json()["status"] == "completed"
    call_command("expire_service_bookings")
    assert Booking.objects.get(pk=pending["id"]).status == Booking.Status.EXPIRED


@pytest.mark.django_db
def test_paused_listing_blocks_new_requests_but_not_existing_ones(pilot, django_user_model):
    _, owner = pilot
    provider_client = as_user(owner)
    alice = as_user(django_user_model.objects.create_user(username="paused"))
    day = timezone.now().date() + timedelta(days=2)
    starts = starts_on(alice, day)
    pending = request_booking(alice, starts[0])

    listing = Listing.objects.get(slug=LISTING)
    paused = provider_client.patch(
        f"/api/provider/spoke-house/listings/{LISTING}/",
        {"published": False, "version": listing.version},
        format="json",
    )
    assert paused.status_code == 200
    assert LISTING not in [
        item["slug"] for item in APIClient().get("/api/services/").json()["results"]
    ]
    blocked = alice.post(
        "/api/bookings/",
        {"slug": LISTING, "start": starts[8], "request_key": str(uuid4())},
        format="json",
    )
    assert blocked.status_code == 404
    assert alice.get("/api/bookings/").json()[0]["id"] == pending["id"]
    assert act(provider_client, pending, "confirm").status_code == 200

    republished = provider_client.patch(
        f"/api/provider/spoke-house/listings/{LISTING}/",
        {"published": True, "exclusions": "Repairs", "version": listing.version + 1},
        format="json",
    )
    assert republished.status_code == 200
    assert request_booking(alice, starts[8])["status"] == "requested"


@pytest.mark.django_db
def test_roles_limit_listings_payments_and_private_details(pilot, django_user_model):
    provider, owner = pilot
    scheduler = django_user_model.objects.create_user(username="front-desk")
    ProviderMembership.objects.create(
        provider=provider, user=scheduler, role=ProviderMembership.Role.SCHEDULER
    )
    alice_user = django_user_model.objects.create_user(username="private-alice")
    alice = as_user(alice_user)
    day = timezone.now().date() + timedelta(days=2)
    booking = request_booking(alice, starts_on(alice, day)[0], notes="Gate code 1234")
    Booking.objects.filter(pk=booking["id"]).update(
        service_address="1 Private Way", instructions="Ring twice"
    )
    ServicePayment.objects.create(booking_id=booking["id"], captured_cents=4500)

    desk = as_user(scheduler)
    listing = Listing.objects.get(slug=LISTING)
    assert (
        desk.patch(
            f"/api/provider/spoke-house/listings/{LISTING}/",
            {"title": "Mine now", "version": listing.version},
            format="json",
        ).status_code
        == 404
    )
    assert desk.get("/api/provider/").json() == [
        {"slug": "spoke-house", "name": "Spoke House", "role": "scheduler"}
    ]

    seen = desk.get("/api/provider/spoke-house/bookings/").json()[0]
    assert seen["payment"] is None
    assert seen["service_address"] == ""
    assert seen["instructions"] == ""
    assert set(seen["allowed_actions"]) == {"confirm", "decline", "propose", "cancel"}

    confirmed = act(desk, seen, "confirm").json()
    assert confirmed["service_address"] == "1 Private Way"
    assert confirmed["instructions"] == "Ring twice"
    assert confirmed["payment"] is None
    owner_view = as_user(owner).get("/api/provider/spoke-house/bookings/").json()[0]
    assert owner_view["payment"]["captured_cents"] == 4500
    assert alice.get("/api/bookings/").json()[0]["payment"]["captured_cents"] == 4500

    act(desk, confirmed, "cancel", reason="schedule")
    after_cancel = desk.get("/api/provider/spoke-house/bookings/").json()[0]
    assert after_cancel["service_address"] == ""
    assert alice.get("/api/bookings/").json()[0]["service_address"] == "1 Private Way"


@pytest.mark.django_db(transaction=True)
def test_concurrent_confirmations_across_services_share_capacity(django_user_model):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    if connection.vendor != "postgresql":
        pytest.skip("PostgreSQL row locking required")
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    member = django_user_model.objects.create_user(username="cross-service-desk")
    ProviderMembership.objects.create(provider=provider, user=member)
    Listing.objects.create(
        provider=provider,
        slug="spoke-house-tune",
        title="Quick tune",
        category="Bike cleaning",
        description="Gears and brakes.",
        scope="Adjust gears",
        price_cents=5000,
        duration_minutes=60,
        published=True,
    )
    day = timezone.now().date() + timedelta(days=2)
    start = starts_on(APIClient(), day)[0]
    bookings = []
    for index, slug in enumerate((LISTING, "spoke-house-tune")):
        customer = as_user(django_user_model.objects.create_user(username=f"cross-{index}"))
        bookings.append(request_booking(customer, start, slug=slug))
    barrier = Barrier(2, timeout=5)

    def confirm(booking):
        try:
            client = as_user(member)
            barrier.wait()
            return act(client, booking, "confirm").status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(confirm, bookings)) == [200, 409]
    assert Booking.objects.filter(status=Booking.Status.CONFIRMED).count() == 1
