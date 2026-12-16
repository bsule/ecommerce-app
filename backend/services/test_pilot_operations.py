from datetime import timedelta
from io import StringIO
from uuid import uuid4

import pytest
from django.core import mail
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import BookingNotification, DiscoveryMetrics, Provider, ProviderMembership


@pytest.mark.django_db
def test_dated_discovery_and_worker(django_user_model, settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    member = django_user_model.objects.create_user(
        username="notice-member", email="workshop@example.test"
    )
    customer = django_user_model.objects.create_user(
        username="notice-customer", email="customer@example.test"
    )
    ProviderMembership.objects.create(provider=provider, user=member)
    client = APIClient()
    day = (timezone.now() + timedelta(days=3)).date().isoformat()
    assert len(client.get("/api/services/", {"zip": "94110", "date": day}).json()["results"]) == 3
    empty = client.get("/api/services/", {"zip": "00000", "date": day}).json()
    assert empty["status"] == "no_coverage"
    metric = DiscoveryMetrics.objects.get()
    assert (metric.searches, metric.available_searches) == (2, 1)

    client.force_authenticate(user=customer)
    start = client.get(
        "/api/services/spoke-house-cleaning/availability/", {"first": day, "last": day}
    ).json()["starts"][0]
    response = client.post(
        "/api/bookings/",
        {"slug": "spoke-house-cleaning", "start": start, "request_key": str(uuid4())},
        format="json",
    )
    assert response.status_code == 201
    assert BookingNotification.objects.count() == 1
    for _ in range(2):
        call_command("run_service_jobs", stdout=StringIO())
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [member.email]
    assert BookingNotification.objects.get().sent_at is not None
