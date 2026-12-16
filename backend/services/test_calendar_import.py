from datetime import UTC, datetime, timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import ExternalBusyTime, Provider, ProviderMembership


@pytest.mark.django_db
def test_calendar_import_blocks_recurring_slots_and_preserves_data_on_error(django_user_model):
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    user = django_user_model.objects.create_user(username="calendar-importer")
    ProviderMembership.objects.create(provider=provider, user=user)
    client = APIClient()
    client.force_authenticate(user=user)
    date = (timezone.now() + timedelta(days=3)).date().isoformat()
    availability = "/api/services/spoke-house-cleaning/availability/"
    start = client.get(availability, {"first": date, "last": date}).json()["starts"][0]
    instant = datetime.fromisoformat(start).astimezone(UTC)
    fmt = "%Y%m%dT%H%M%SZ"
    calendar = "\r\n".join(
        [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Fixture//EN",
            "BEGIN:VEVENT",
            "UID:test-event",
            f"DTSTART:{instant.strftime(fmt)}",
            f"DTEND:{(instant + timedelta(hours=1)).strftime(fmt)}",
            "RRULE:FREQ=DAILY;COUNT=2",
            "SUMMARY:Private event name",
            "END:VEVENT",
            "END:VCALENDAR",
            "",
        ]
    )
    endpoint = "/api/provider/spoke-house/calendar/import/"
    response = client.put(endpoint, {"calendar": calendar, "version": 1}, format="json")
    assert response.status_code == 200
    assert response.json()["busy_count"] == 2
    assert start not in client.get(availability, {"first": date, "last": date}).json()["starts"]
    assert client.put(endpoint, {"calendar": "", "version": 1}, format="json").status_code == 409
    assert (
        client.put(endpoint, {"calendar": "broken", "version": 2}, format="json").status_code == 400
    )
    assert ExternalBusyTime.objects.count() == 2
    assert client.put(endpoint, {"calendar": "", "version": 2}, format="json").status_code == 200
    assert start in client.get(availability, {"first": date, "last": date}).json()["starts"]
