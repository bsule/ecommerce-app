from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, Listing, ProviderMembership


@pytest.mark.django_db
def test_customer_accepts_only_the_current_offer(django_user_model):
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
    ).json()["starts"][0]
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
    assert booking.service_address == "123 Private Street"
    assert (booking.status, booking.price_cents, booking.scope) == (
        Booking.Status.CONFIRMED,
        6000,
        "Wheel and frame wash",
    )
