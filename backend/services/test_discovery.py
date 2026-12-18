from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from .models import CalendarDay, Listing, Provider


def slugs(response):
    return [service["slug"] for service in response.json()["results"]]


@pytest.mark.django_db
def test_public_service_discovery_filters_and_hides_unapproved_listings(client):
    call_command("seed_services")
    call_command("seed_services")
    assert Listing.objects.count() == 3
    Provider.objects.filter(slug="spoke-house").update(approved=False)

    response = client.get("/api/services/", {"zip": "94110", "q": "bike wash"})
    assert response.status_code == 200
    assert slugs(response) == ["corner-cycle-cleaning"]
    assert client.get("/api/services/spoke-house-cleaning/").status_code == 404
    assert client.get("/api/services/", {"zip": "00000"}).json()["status"] == "no_coverage"
    assert client.get("/api/services/", {"zip": "941"}).status_code == 400


@pytest.mark.django_db
def test_discovery_filters_explain_empty_results_and_paginate(client):
    call_command("seed_services")
    everything = client.get("/api/services/").json()
    assert everything["status"] == "ok"
    assert everything["categories"] == ["Bike cleaning"]
    assert everything["count"] == 3
    first = everything["results"][0]
    assert first["earliest_start"] is not None
    assert first["rating_count"] == 0
    assert "dropoff_instructions" not in first

    assert slugs(client.get("/api/services/", {"max_price": 4500})) == [
        "corner-cycle-cleaning",
        "spoke-house-cleaning",
    ]
    assert client.get("/api/services/", {"mode": "in_home"}).json()["status"] == "no_match"
    Listing.objects.filter(slug="still-wheel-cleaning").update(offers_in_home=True)
    assert slugs(client.get("/api/services/", {"mode": "in_home"})) == ["still-wheel-cleaning"]
    assert (
        client.get("/api/services/", {"zip": "94110", "category": "Plumbing"}).json()["status"]
        == "no_match"
    )

    day = (timezone.now() + timedelta(days=3)).date()
    for provider in Provider.objects.all():
        CalendarDay.objects.create(provider=provider, key=day.isoformat(), windows=[])
    closed = client.get("/api/services/", {"zip": "94110", "date": day.isoformat()}).json()
    assert closed["status"] == "no_availability"
    assert closed["results"] == []

    template = Listing.objects.get(slug="spoke-house-cleaning")
    for index in range(13):
        template.pk = None
        template.slug = f"extra-{index:02d}"
        template.price_cents = 9000 + index
        template.save()
    page_one = client.get("/api/services/").json()
    assert (page_one["count"], page_one["pages"], len(page_one["results"])) == (16, 2, 12)
    page_two = client.get("/api/services/", {"page": 2}).json()
    assert [item["slug"] for item in page_two["results"]] == [
        "extra-09",
        "extra-10",
        "extra-11",
        "extra-12",
    ]
    assert client.get("/api/services/", {"page": 9}).json()["page"] == 2


@pytest.mark.django_db
def test_providers_manage_coverage_and_preview_drafts(client, django_user_model):
    from .models import ProviderMembership

    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    owner = django_user_model.objects.create_user(username="coverage-owner")
    desk = django_user_model.objects.create_user(username="coverage-desk")
    ProviderMembership.objects.create(provider=provider, user=owner, role="owner")
    ProviderMembership.objects.create(provider=provider, user=desk, role="scheduler")
    url = "/api/provider/spoke-house/coverage/"

    client.force_login(desk)
    assert client.get(url).json() == {"zip_codes": ["94103", "94110"]}
    assert client.put(url, {"zip_codes": []}, content_type="application/json").status_code == 404

    client.force_login(owner)
    saved = client.put(
        url, {"zip_codes": ["02134", "94110", "02134"]}, content_type="application/json"
    )
    assert saved.json() == {"zip_codes": ["02134", "94110"]}
    assert slugs(client.get("/api/services/", {"zip": "02134"})) == ["spoke-house-cleaning"]
    assert "spoke-house-cleaning" not in slugs(client.get("/api/services/", {"zip": "94103"}))

    Listing.objects.filter(slug="spoke-house-cleaning").update(published=False)
    day = (timezone.now() + timedelta(days=2)).date().isoformat()
    preview = client.get(
        "/api/provider/spoke-house/listings/spoke-house-cleaning/preview/",
        {"first": day, "last": day},
    ).json()
    assert preview["listing"]["title"] == "Bike wash & drivetrain clean"
    assert preview["starts"]
    assert preview["problems"] == ["List what the service does not include."]
