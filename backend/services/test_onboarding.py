import pytest
from rest_framework.test import APIClient

from .models import ApplicationEvent, ProviderApplication, ProviderMembership
from .onboarding import review_application


@pytest.mark.django_db
def test_application_return_approval_and_publication(django_user_model):
    applicant = django_user_model.objects.create_user(username="applicant")
    reviewer = django_user_model.objects.create_user(username="reviewer", is_staff=True)
    client = APIClient()
    url = "/api/provider/application/"
    payload = {
        "name": "Neighborhood Cycles",
        "neighborhood": "Mission",
        "contact_email": "bikes@example.test",
        "category": "Bike cleaning",
        "zip_codes": ["94110"],
    }
    client.force_authenticate(user=applicant)
    assert client.get(url).status_code == 404
    assert client.put(url, payload, format="json").status_code == 200
    assert client.put(url, payload, format="json").status_code == 409
    application = ProviderApplication.objects.get(applicant=applicant)
    review_application(application.pk, reviewer, "returned", "Confirm the workshop name.")
    assert client.get(url).json()["reason"] == "Confirm the workshop name."
    assert client.put(url, payload, format="json").status_code == 200
    review_application(application.pk, reviewer, "approved", "")
    assert ApplicationEvent.objects.count() == 4
    provider = ProviderMembership.objects.get(user=applicant).provider

    listings = f"/api/provider/{provider.slug}/listings/"
    created = client.post(
        listings,
        {
            "title": "Bike wash",
            "category": "Bike cleaning",
            "description": "A wash for your bicycle.",
            "scope": "Wash and dry",
            "duration_minutes": 30,
            "price_cents": 3500,
            "published": True,
        },
        format="json",
    )
    assert created.status_code == 201
    assert created.json()["published"] is False
    listing = f"{listings}{created.json()['slug']}/"
    assert client.patch(listing, {"published": True}, format="json").status_code == 400
    assert (
        client.put(
            f"/api/provider/{provider.slug}/calendar/",
            {"key": "0", "windows": [[540, 1020]], "version": 1},
            format="json",
        ).status_code
        == 200
    )
    assert client.patch(listing, {"published": True}, format="json").status_code == 200
    assert client.get("/api/services/?zip=94110").json()[0]["title"] == "Bike wash"
    client.force_authenticate(user=reviewer)
    assert client.get(url).status_code == 404
    assert client.patch(listing, {"published": False}, format="json").status_code == 404
