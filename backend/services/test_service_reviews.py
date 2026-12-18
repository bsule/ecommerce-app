from datetime import timedelta
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, ProviderMembership, ServiceReview, ServiceReviewReport


@pytest.mark.django_db
def test_verified_review_requires_customer_and_completed_booking(django_user_model):
    call_command("seed_services")
    customer = django_user_model.objects.create_user(username="review-customer")
    other = django_user_model.objects.create_user(username="review-stranger")
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    now = timezone.now()
    start = now - timedelta(hours=2)
    booking = Booking.objects.create(
        customer=customer,
        provider=listing.provider,
        listing=listing,
        start=start,
        requested_start=start,
        occupied_start=start,
        end=now,
        occupied_end=now,
        deadline=start,
        title=listing.title,
        scope=listing.scope,
        price_cents=listing.price_cents,
        duration_minutes=60,
        buffer_before=0,
        buffer_after=0,
        request_key=uuid4(),
        notes="Private customer note",
    )
    path = f"/api/bookings/{booking.pk}/review/"
    public = f"/api/services/{listing.slug}/reviews/"
    client = APIClient()
    client.force_authenticate(user=customer)
    assert client.put(path, {"rating": 5}, format="json").status_code == 409
    booking.status = Booking.Status.COMPLETED
    booking.save(update_fields=["status"])
    client.force_authenticate(user=other)
    assert client.put(path, {"rating": 5}, format="json").status_code == 404
    client.force_authenticate(user=customer)
    for rating in (5, 4):
        assert (
            client.put(path, {"rating": rating, "comment": "Great wash"}, format="json").status_code
            == 200
        )
    assert ServiceReview.objects.count() == 1
    body = client.get(public).json()
    created = body["reviews"][0].pop("created_at")
    assert created
    assert body == {
        "count": 1,
        "average": 4.0,
        "service_count": 1,
        "service_average": 4.0,
        "reviews": [
            {
                "rating": 4,
                "comment": "Great wash",
                "service": booking.title,
                "this_service": True,
                "verified": True,
            }
        ],
    }
    report = f"/api/service-reviews/{ServiceReview.objects.get().pk}/report/"
    assert client.post(report, {"reason": "Please review."}).status_code == 404
    ProviderMembership.objects.create(provider=listing.provider, user=other)
    client.force_authenticate(user=other)
    for _ in range(2):
        assert client.post(report, {"reason": "Please review."}).status_code == 204
    assert ServiceReviewReport.objects.count() == 1
    client.force_authenticate(user=customer)
    assert client.delete(path).status_code == 204
    assert client.get(public).json()["count"] == 0
