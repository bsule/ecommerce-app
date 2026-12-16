import pytest
from django.core.exceptions import ValidationError as DjangoValidationError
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
    draft = client.put(url, {"name": "Neighborhood Cycles", "submit": False}, format="json")
    assert draft.status_code == 200
    assert draft.json()["status"] == "draft"
    assert client.get(url).json()["name"] == "Neighborhood Cycles"
    payload["categories"] = ["Bike tune-ups"]
    payload["operating_mode"] = "both"
    submitted = client.put(url, payload, format="json")
    assert submitted.status_code == 200
    assert submitted.json()["categories"] == ["Bike cleaning", "Bike tune-ups"]
    assert submitted.json()["revision"] == 1
    assert client.put(url, payload, format="json").status_code == 409
    application = ProviderApplication.objects.get(applicant=applicant)
    review_application(application.pk, reviewer, "returned", "Confirm the workshop name.")
    assert client.get(url).json()["reason"] == "Confirm the workshop name."
    assert client.put(url, payload, format="json").status_code == 200
    review_application(application.pk, reviewer, "approved", "")
    with pytest.raises(DjangoValidationError):
        review_application(application.pk, reviewer, "approved", "")
    assert ProviderMembership.objects.filter(user=applicant).count() == 1
    assert ApplicationEvent.objects.count() == 4
    revisions = ApplicationEvent.objects.filter(status="submitted").order_by("revision")
    assert [event.revision for event in revisions] == [1, 2]
    assert revisions[0].snapshot["operating_mode"] == "both"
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
    missing = client.patch(listing, {"published": True, "version": 1}, format="json")
    assert missing.status_code == 400
    assert missing.json()["fields"]["published"] == [
        "Set weekly hours.",
        "List what the service does not include.",
    ]
    assert (
        client.put(
            f"/api/provider/{provider.slug}/calendar/",
            {"key": "0", "windows": [[540, 1020]], "version": 1},
            format="json",
        ).status_code
        == 200
    )
    edit = {"exclusions": "Repairs", "version": 1}
    assert client.patch(listing, edit, format="json").json()["version"] == 2
    stale = client.patch(listing, {**edit, "title": "Old tab"}, format="json")
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_version"
    assert (
        client.patch(listing, {"published": True, "version": 2}, format="json").status_code == 200
    )
    assert client.get("/api/services/?zip=94110").json()["results"][0]["title"] == "Bike wash"
    client.force_authenticate(user=reviewer)
    assert client.get(url).status_code == 404
    assert (
        client.patch(listing, {"published": False, "version": 3}, format="json").status_code == 404
    )


@pytest.mark.django_db
def test_owner_can_grant_and_revoke_scheduler_access(django_user_model):
    from .models import Provider

    owner = django_user_model.objects.create_user(username="team-owner")
    scheduler = django_user_model.objects.create_user(username="team-scheduler")
    provider = Provider.objects.create(name="Team Bikes", slug="team-bikes", approved=True)
    ProviderMembership.objects.create(provider=provider, user=owner, role="owner")
    client = APIClient()
    client.force_authenticate(user=owner)
    team = "/api/provider/team-bikes/team/"
    result = client.put(team, {"username": scheduler.username, "role": "scheduler"})
    assert result.status_code == 200
    member_id = result.json()["id"]
    client.force_authenticate(user=scheduler)
    assert client.get(team).status_code == 404
    assert client.get("/api/provider/team-bikes/calendar/").status_code == 200
    assert client.post("/api/provider/team-bikes/listings/", {}).status_code == 404
    client.force_authenticate(user=owner)
    assert client.delete(f"{team}{member_id}/").status_code == 204
    client.force_authenticate(user=scheduler)
    assert client.get("/api/provider/team-bikes/calendar/").status_code == 404
