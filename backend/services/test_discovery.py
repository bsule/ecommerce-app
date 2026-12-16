import pytest
from django.core.management import call_command

from .models import Listing, Provider


@pytest.mark.django_db
def test_public_service_discovery_filters_and_hides_unapproved_listings(client):
    call_command("seed_services")
    call_command("seed_services")
    assert Listing.objects.count() == 3
    Provider.objects.filter(slug="spoke-house").update(approved=False)

    response = client.get("/api/services/", {"zip": "94110", "q": "bike wash"})
    assert response.status_code == 200
    assert [service["slug"] for service in response.json()] == ["corner-cycle-cleaning"]
    assert client.get("/api/services/spoke-house-cleaning/").status_code == 404
    assert client.get("/api/services/", {"zip": "00000"}).json() == []
    assert client.get("/api/services/", {"zip": "941"}).status_code == 400
