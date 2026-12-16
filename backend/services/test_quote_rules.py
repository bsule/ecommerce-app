from datetime import datetime, timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, Provider, ProviderMembership, ServiceJob


def as_user(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def market(django_user_model):
    call_command("seed_services")
    Listing.objects.filter(slug__in=["spoke-house-cleaning", "still-wheel-cleaning"]).update(
        offers_in_home=True
    )
    owners = {}
    for slug in ("spoke-house", "still-wheel"):
        user = django_user_model.objects.create_user(username=f"{slug}-owner")
        ProviderMembership.objects.create(
            provider=Provider.objects.get(slug=slug), user=user, role="owner"
        )
        owners[slug] = as_user(user)
    customer = django_user_model.objects.create_user(username="quote-rules-customer")
    return owners, as_user(customer)


def post_job(client, **extra):
    return client.post(
        "/api/service-jobs/",
        {
            "zip_code": "94110",
            "category": "Bike cleaning",
            "scope": "Wash two bikes",
            "service_address": "9 Hidden Court",
            **extra,
        },
        format="json",
    )


def offer(client, job_id, slug, start, price=5000):
    listing = Listing.objects.get(slug=f"{slug}-cleaning")
    return client.put(
        f"/api/service-jobs/{job_id}/offers/",
        {"listing": listing.pk, "price_cents": price, "scope": "Two bikes", "start": start},
        format="json",
    )


def first_start(slug, days=3, index=4):
    day = (timezone.now() + timedelta(days=days)).date().isoformat()
    return (
        APIClient()
        .get(f"/api/services/{slug}-cleaning/availability/", {"first": day, "last": day})
        .json()["starts"][index]
    )


@pytest.mark.django_db
def test_jobs_need_coverage_and_expose_their_status(market):
    _, customer = market
    nowhere = post_job(customer, zip_code="00000")
    assert nowhere.status_code == 400
    assert "zip_code" in nowhere.json()["fields"]
    job = post_job(customer).json()
    assert job["status"] == "open"
    closed = customer.post(f"/api/service-jobs/{job['id']}/close/").json()
    assert closed["status"] == "closed"
    other = post_job(customer).json()
    ServiceJob.objects.filter(pk=other["id"]).update(expires_at=timezone.now())
    statuses = {row["id"]: row["status"] for row in customer.get("/api/service-jobs/").json()}
    assert statuses[other["id"]] == "expired"


@pytest.mark.django_db
def test_withdrawn_expired_and_revised_offers_explain_what_remains(market, django_user_model):
    owners, customer = market
    job = post_job(customer).json()
    spoke = offer(owners["spoke-house"], job["id"], "spoke-house", first_start("spoke-house"))
    still = offer(owners["still-wheel"], job["id"], "still-wheel", first_start("still-wheel"))
    assert spoke.status_code == still.status_code == 200
    spoke, still = spoke.json(), still.json()

    # Schedulers can't withdraw offers; owners can.
    desk = django_user_model.objects.create_user(username="spoke-desk")
    ProviderMembership.objects.create(
        provider=Provider.objects.get(slug="spoke-house"), user=desk, role="scheduler"
    )
    withdraw = f"/api/service-jobs/{job['id']}/offers/{spoke['id']}/withdraw/"
    assert as_user(desk).post(withdraw, {"revision": spoke["revision"]}).status_code == 404
    withdrawn = owners["spoke-house"].post(withdraw, {"revision": spoke["revision"]})
    assert withdrawn.json()["status"] == "withdrawn"

    gone = customer.post(
        f"/api/service-jobs/{job['id']}/offers/{spoke['id']}/accept/",
        {"revision": withdrawn.json()["revision"]},
    )
    assert gone.status_code == 409
    assert gone.json()["details"] == {"open_offers": [still["id"]]}
    assert "1 other offer(s) are still open" in gone.json()["message"]

    revised = offer(
        owners["still-wheel"], job["id"], "still-wheel", first_start("still-wheel"), price=6500
    ).json()
    stale = customer.post(
        f"/api/service-jobs/{job['id']}/offers/{still['id']}/accept/",
        {"revision": still["revision"]},
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_version"
    assert revised["revision"] == still["revision"] + 1

    from .models import ServiceOffer

    ServiceOffer.objects.filter(pk=still["id"]).update(expires_at=timezone.now())
    offers = customer.get(f"/api/service-jobs/{job['id']}/offers/").json()
    assert {row["id"]: row["status"] for row in offers} == {
        spoke["id"]: "withdrawn",
        still["id"]: "expired",
    }


@pytest.mark.django_db
def test_in_home_travel_time_blocks_adjacent_appointments(market, django_user_model):
    owners, customer = market
    Listing.objects.filter(slug="spoke-house-cleaning").update(travel_minutes=30)
    start = first_start("spoke-house")
    job = post_job(customer).json()
    sent = offer(owners["spoke-house"], job["id"], "spoke-house", start).json()
    accepted = customer.post(
        f"/api/service-jobs/{job['id']}/offers/{sent['id']}/accept/", {"revision": sent["revision"]}
    )
    assert accepted.status_code == 200
    booking = Booking.objects.get(pk=accepted.json()["booking"])
    assert (booking.buffer_before, booking.buffer_after) == (30, 30)

    begin = datetime.fromisoformat(start)
    day = begin.date().isoformat()
    remaining = {
        datetime.fromisoformat(value)
        for value in APIClient()
        .get("/api/services/spoke-house-cleaning/availability/", {"first": day, "last": day})
        .json()["starts"]
    }
    # A 60-minute drop-off can't start within the visit plus 30 minutes of travel each side.
    blocked = {begin + timedelta(minutes=offset) for offset in range(-75, 90, 15)}
    assert not blocked & remaining
    # Without the travel time, a drop-off ending right before the visit would fit.
    assert begin - timedelta(minutes=60) not in remaining
    assert any(value >= begin + timedelta(minutes=90) for value in remaining)


@pytest.mark.django_db(transaction=True)
def test_concurrent_acceptance_creates_exactly_one_booking(market):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    if connection.vendor != "postgresql":
        pytest.skip("PostgreSQL row locking required")
    owners, customer = market
    job = post_job(customer).json()
    offers = [
        offer(owners[slug], job["id"], slug, first_start(slug)).json()
        for slug in ("spoke-house", "still-wheel")
    ]
    barrier = Barrier(2, timeout=5)
    user = customer.handler._force_user

    def accept(row):
        try:
            client = as_user(user)
            barrier.wait()
            return client.post(
                f"/api/service-jobs/{job['id']}/offers/{row['id']}/accept/",
                {"revision": row["revision"]},
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(accept, offers)) == [200, 409]
    assert Booking.objects.filter(customer=user).count() == 1
    assert ServiceJob.objects.get(pk=job["id"]).booking_id is not None
