import re
from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth.models import Group
from django.core import mail
from django.core.management import CommandError, call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import (
    Booking,
    BookingNotification,
    CalendarSyncStatus,
    Listing,
    NotificationPreference,
    Provider,
    ProviderMembership,
    StaffCalendar,
    WorkerHeartbeat,
)
from .notifications import record_event


def as_user(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def pilot(django_user_model):
    call_command("seed_services")
    provider = Provider.objects.get(slug="spoke-house")
    owner = django_user_model.objects.create_user(username="ops-owner", email="o@example.com")
    ProviderMembership.objects.create(
        provider=provider, user=owner, role=ProviderMembership.Role.OWNER
    )
    customer = django_user_model.objects.create_user(username="ops-customer", email="c@example.com")
    return provider, owner, customer


def make_booking(customer, *, staff_calendar=None, days=2):
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    start = timezone.now() + timedelta(days=days)
    return Booking.objects.create(
        provider=listing.provider,
        listing=listing,
        customer=customer,
        staff_calendar=staff_calendar,
        start=start,
        requested_start=start,
        end=start + timedelta(hours=1),
        occupied_start=start,
        occupied_end=start + timedelta(hours=1),
        deadline=start,
        status=Booking.Status.CONFIRMED,
        title=listing.title,
        scope=listing.scope,
        price_cents=4500,
        duration_minutes=60,
        buffer_before=0,
        buffer_after=0,
        request_key=uuid4(),
    )


@pytest.mark.django_db
def test_worker_retries_with_backoff_then_fails_and_records_heartbeat(pilot, settings, monkeypatch):
    provider, owner, customer = pilot
    booking = make_booking(customer)
    record_event(booking=booking, action="confirmed", actor=owner)
    row = BookingNotification.objects.get(recipient=customer)

    def broken(*args, **kwargs):
        raise ConnectionError("smtp down for c@example.com")

    monkeypatch.setattr("services.management.commands.run_service_jobs.send_mail", broken)
    call_command("run_service_jobs")
    row.refresh_from_db()
    assert row.status == BookingNotification.Status.RETRYING
    assert row.attempts == 1
    # Addresses in exception text never reach the database.
    assert row.last_error == "ConnectionError"
    first_delay = row.next_attempt - timezone.now()
    assert timedelta(minutes=1) < first_delay <= timedelta(minutes=2)

    # Running again before the retry time does nothing.
    call_command("run_service_jobs")
    row.refresh_from_db()
    assert row.attempts == 1

    for _ in range(BookingNotification.MAX_ATTEMPTS - 1):
        BookingNotification.objects.filter(pk=row.pk).update(next_attempt=timezone.now())
        call_command("run_service_jobs")
    row.refresh_from_db()
    assert row.status == BookingNotification.Status.FAILED
    assert row.attempts == BookingNotification.MAX_ATTEMPTS
    BookingNotification.objects.filter(pk=row.pk).update(next_attempt=timezone.now())
    call_command("run_service_jobs")
    row.refresh_from_db()
    assert row.attempts == BookingNotification.MAX_ATTEMPTS

    beat = WorkerHeartbeat.objects.get(name="service_jobs")
    assert beat.last_error == ""
    assert beat.last_success_at is not None

    ops = owner.__class__.objects.create_user(username="ops-staff", is_staff=True)
    ops.groups.add(Group.objects.get(name="Marketplace support"))
    worker = as_user(ops).get("/api/staff/marketplace/summary/").json()["worker"]
    assert worker["state"] == "ok"
    assert worker["failed_notifications"] == 1

    # The viewer sees the delivery state of each update in appointment history.
    events = as_user(customer).get("/api/bookings/").json()[0]["events"]
    assert events[-1]["delivery"] == "failed"


@pytest.mark.django_db
def test_preferences_skip_email_and_heartbeat_goes_stale(pilot, client, settings):
    provider, owner, customer = pilot
    api = as_user(customer)
    assert api.get("/api/notification-preferences/").json() == {"email_updates": True}
    response = api.put("/api/notification-preferences/", {"email_updates": False}, format="json")
    assert response.status_code == 200
    assert NotificationPreference.objects.get(user=customer).email_updates is False

    booking = make_booking(customer)
    record_event(booking=booking, action="confirmed", actor=owner)
    call_command("run_service_jobs")
    assert BookingNotification.objects.get(recipient=customer).status == "skipped"
    assert mail.outbox == []
    assert client.get("/api/health/").json() == {"status": "ok", "worker": "ok"}
    call_command("service_worker_status")

    WorkerHeartbeat.objects.update(last_run_at=timezone.now() - timedelta(hours=1))
    response = client.get("/api/health/")
    assert response.status_code == 200
    assert response.json()["worker"] == "stale"
    with pytest.raises(CommandError):
        call_command("service_worker_status")


@pytest.mark.django_db
def test_calendar_sync_status_is_visible_to_the_team(pilot, tmp_path):
    provider, owner, customer = pilot
    api = as_user(owner)
    endpoint = "/api/provider/spoke-house/calendar/import/"
    assert api.get(endpoint).status_code == 204
    (tmp_path / "spoke-house.ics").write_text("not a calendar")
    call_command("sync_service_calendars", str(tmp_path))
    status = api.get(endpoint).json()
    assert status["source"] == "feed"
    assert status["last_success_at"] is None
    assert "could not be read" in status["last_error"]
    (tmp_path / "spoke-house.ics").write_text(
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Fixture//EN\r\nEND:VCALENDAR\r\n"
    )
    call_command("sync_service_calendars", str(tmp_path))
    status = api.get(endpoint).json()
    assert status["last_error"] == ""
    assert status["last_success_at"] is not None
    assert CalendarSyncStatus.objects.get(provider=provider).busy_count == 0
    outsider = owner.__class__.objects.create_user(username="sync-outsider")
    assert as_user(outsider).get(endpoint).status_code == 404


@pytest.mark.django_db
def test_removing_a_member_protects_their_appointments(pilot, django_user_model):
    provider, owner, customer = pilot
    worker = django_user_model.objects.create_user(username="ops-mechanic")
    membership = ProviderMembership.objects.create(
        provider=provider, user=worker, role=ProviderMembership.Role.SCHEDULER
    )
    calendar = StaffCalendar.objects.create(provider=provider, membership=membership)
    booking = make_booking(customer, staff_calendar=calendar)
    api = as_user(owner)
    endpoint = f"/api/provider/spoke-house/team/{membership.pk}/"

    response = api.delete(endpoint)
    assert response.status_code == 409
    assert response.json()["code"] == "affects_appointments"
    assert ProviderMembership.objects.filter(pk=membership.pk).exists()

    version = Provider.objects.get(pk=provider.pk).calendar_version
    calendar_endpoint = f"/api/provider/spoke-house/team/{membership.pk}/calendar/"
    response = api.put(
        calendar_endpoint,
        {"key": "0", "windows": [], "version": version, "enabled": False},
        format="json",
    )
    assert response.status_code == 409
    assert response.json()["code"] == "affects_appointments"

    response = api.delete(f"{endpoint}?keep_appointments=true")
    assert response.status_code == 204
    booking.refresh_from_db()
    assert booking.staff_calendar is None
    assert booking.status == Booking.Status.CONFIRMED
    assert Provider.objects.get(pk=provider.pk).calendar_version == version + 1


@pytest.mark.django_db
def test_password_reset_link_works_once(client, django_user_model, settings):
    user = django_user_model.objects.create_user(
        username="forgetful", email="forgetful@example.com", password="Old-pass-123!"
    )
    assert client.post("/api/users/password-reset/", {"email": "nobody@example.com"}).status_code
    assert mail.outbox == []
    response = client.post("/api/users/password-reset/", {"email": "Forgetful@example.com"})
    assert response.status_code == 204
    assert len(mail.outbox) == 1
    link = re.search(r"uid=([\w-]+)&token=([\w-]+)", mail.outbox[0].body)
    uid, token = link.groups()

    confirm = "/api/users/password-reset/confirm/"
    weak = client.post(confirm, {"uid": uid, "token": token, "new_password": "short"})
    assert weak.status_code == 400
    ok = client.post(confirm, {"uid": uid, "token": token, "new_password": "New-pass-456!"})
    assert ok.status_code == 204
    user.refresh_from_db()
    assert user.check_password("New-pass-456!")
    again = client.post(confirm, {"uid": uid, "token": token, "new_password": "Another-789!"})
    assert again.status_code == 400
    assert "token" in again.json()["fields"]
