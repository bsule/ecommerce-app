from datetime import timedelta
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, ProviderMembership, ServiceReview


def completed_booking(customer, listing_slug="spoke-house-cleaning", status="completed"):
    listing = Listing.objects.get(slug=listing_slug)
    start = timezone.now() - timedelta(days=2)
    return Booking.objects.create(
        provider=listing.provider,
        listing=listing,
        customer=customer,
        start=start,
        requested_start=start,
        end=start + timedelta(hours=1),
        occupied_start=start,
        occupied_end=start + timedelta(hours=1),
        deadline=start,
        status=status,
        title=listing.title,
        scope=listing.scope,
        price_cents=listing.price_cents,
        duration_minutes=60,
        buffer_before=0,
        buffer_after=0,
        request_key=uuid4(),
    )


def review(client, booking, rating=5):
    return client.put(f"/api/bookings/{booking.pk}/review/", {"rating": rating}, format="json")


@pytest.mark.django_db
@pytest.mark.parametrize("status", ["requested", "confirmed", "cancelled", "declined", "expired"])
def test_only_completed_appointments_can_be_reviewed(django_user_model, status):
    call_command("seed_services")
    customer = django_user_model.objects.create_user(username=f"ineligible-{status}")
    client = APIClient()
    client.force_authenticate(user=customer)
    response = review(client, completed_booking(customer, status=status))
    assert response.status_code == 409
    assert not ServiceReview.objects.exists()


@pytest.mark.django_db
def test_providers_cannot_review_themselves_and_payment_does_not_qualify(django_user_model):
    call_command("seed_services")
    owner = django_user_model.objects.create_user(username="self-reviewer")
    booking = completed_booking(owner)
    ProviderMembership.objects.create(provider=booking.provider, user=owner, role="owner")
    client = APIClient()
    client.force_authenticate(user=owner)
    assert review(client, booking).status_code == 409


@pytest.mark.django_db
def test_moderation_and_service_counts_update_public_totals(django_user_model):
    call_command("seed_services")
    customer = django_user_model.objects.create_user(username="multi-reviewer")
    client = APIClient()
    client.force_authenticate(user=customer)
    Listing.objects.create(
        provider=Listing.objects.get(slug="spoke-house-cleaning").provider,
        slug="spoke-house-tune",
        title="Tune-up",
        category="Bike cleaning",
        description="Gears",
        scope="Gears",
        price_cents=6000,
        duration_minutes=60,
        published=True,
    )
    first = completed_booking(customer)
    second = completed_booking(customer, "spoke-house-tune")
    review(client, first, 5)
    review(client, second, 1)
    public = APIClient().get("/api/services/spoke-house-cleaning/reviews/").json()
    assert (public["count"], public["average"]) == (2, 3.0)
    assert (public["service_count"], public["service_average"]) == (1, 5.0)
    listing = APIClient().get("/api/services/spoke-house-cleaning/").json()
    assert (listing["rating_count"], listing["rating_average"]) == (2, 3.0)

    ServiceReview.objects.filter(booking=second).update(hidden=True, moderation_reason="Abuse")
    public = APIClient().get("/api/services/spoke-house-cleaning/reviews/").json()
    assert (public["count"], public["average"]) == (1, 5.0)
    # A repeat appointment earns its own review; nothing carries over.
    third = completed_booking(customer)
    assert review(client, third, 4).status_code == 200
    assert ServiceReview.objects.filter(booking__customer=customer).count() == 3


@pytest.mark.django_db(transaction=True)
def test_concurrent_review_submissions_create_one_review(django_user_model):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connection, connections

    if connection.vendor != "postgresql":
        pytest.skip("PostgreSQL row locking required")
    call_command("seed_services")
    customer = django_user_model.objects.create_user(username="double-submit")
    booking = completed_booking(customer)
    barrier = Barrier(3, timeout=5)

    def submit(rating):
        try:
            client = APIClient()
            client.force_authenticate(user=customer)
            barrier.wait()
            return review(client, booking, rating).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=3) as executor:
        assert list(executor.map(submit, (3, 4, 5))) == [200, 200, 200]
    assert ServiceReview.objects.filter(booking=booking).count() == 1
