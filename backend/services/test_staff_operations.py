import hashlib
import hmac
import json
from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from .models import (
    Booking,
    BookingEvent,
    Listing,
    ProcessorEvent,
    ProviderApplication,
    ServicePayment,
    ServicePaymentEvent,
    ServiceReview,
    ServiceReviewReport,
)

BASE = "/api/staff/marketplace"


def as_user(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def staff(django_user_model):
    support = django_user_model.objects.create_user(username="support", is_staff=True)
    support.groups.add(Group.objects.get(name="Marketplace support"))
    ops = django_user_model.objects.create_user(username="ops", is_staff=True)
    ops.groups.add(Group.objects.get(name="Marketplace operations"))
    plain = django_user_model.objects.create_user(username="plain-staff", is_staff=True)
    return as_user(support), as_user(ops), as_user(plain)


def make_booking(customer, status=Booking.Status.CONFIRMED, days=2):
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    start = timezone.now() + timedelta(days=days)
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
        price_cents=4500,
        duration_minutes=60,
        buffer_before=0,
        buffer_after=0,
        notes="Private gate code 9876",
        request_key=uuid4(),
    )


@pytest.mark.django_db
def test_support_reads_queues_and_only_operations_can_act(staff, django_user_model):
    support, ops, plain = staff
    applicant = django_user_model.objects.create_user(username="queue-applicant")
    application = ProviderApplication.objects.create(
        applicant=applicant,
        name="Queue Cycles",
        neighborhood="Sunset",
        contact_email="queue@example.test",
        category="Bike cleaning",
        zip_codes=["94122"],
        revision=1,
    )
    assert plain.get(f"{BASE}/summary/").status_code == 403
    assert as_user(applicant).get(f"{BASE}/applications/").status_code == 403
    summary = support.get(f"{BASE}/summary/").json()
    assert summary["applications"] == 1
    assert summary["can_manage"] is False
    assert support.get(f"{BASE}/applications/").json()[0]["name"] == "Queue Cycles"

    decision = f"{BASE}/applications/{application.pk}/decision/"
    assert support.post(decision, {"decision": "approved"}, format="json").status_code == 403
    returned = ops.post(decision, {"decision": "returned"}, format="json")
    assert returned.status_code == 409
    approved = ops.post(decision, {"decision": "approved"}, format="json")
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert approved.json()["history"][-1]["actor"] == "ops"
    again = ops.post(decision, {"decision": "approved"}, format="json")
    assert again.status_code == 409
    assert applicant.providermembership_set.count() == 1


@pytest.mark.django_db
def test_listing_and_review_reports_are_resolved_with_an_audit_trail(staff, django_user_model):
    call_command("seed_services")
    _, ops, _ = staff
    customer = django_user_model.objects.create_user(username="reporter")
    other = django_user_model.objects.create_user(username="second-reporter")
    report = {"reason": "The photos show a different shop."}
    path = "/api/services/spoke-house-cleaning/report/"
    assert as_user(customer).post(path, report, format="json").status_code == 201
    assert as_user(customer).post(path, report, format="json").status_code == 409
    assert as_user(other).post(path, report, format="json").status_code == 201

    queue = ops.get(f"{BASE}/reports/").json()
    assert {row["kind"] for row in queue} == {"listing"}
    first = queue[0]
    assert first["visible"] is True
    note = {"action": "hide", "note": "Confirmed misleading photos"}
    assert (
        ops.post(f"{BASE}/reports/listing/{first['id']}/resolve/", {"action": "hide"}).status_code
        == 400
    )
    resolved = ops.post(f"{BASE}/reports/listing/{first['id']}/resolve/", note, format="json")
    assert resolved.status_code == 200
    assert resolved.json()["visible"] is False
    assert resolved.json()["resolved_by"] == "ops"
    assert ops.get(f"{BASE}/reports/").json() == []
    listing = Listing.objects.get(slug="spoke-house-cleaning")
    assert (listing.published, listing.version) == (False, 2)

    booking = make_booking(customer, status=Booking.Status.COMPLETED)
    review = ServiceReview.objects.create(booking=booking, rating=1, comment="Rude!")
    ServiceReviewReport.objects.create(review=review, reporter=other, reason="Abusive")
    row = ops.get(f"{BASE}/reports/").json()[0]
    assert row["kind"] == "review"
    keep = ops.post(
        f"{BASE}/reports/review/{row['id']}/resolve/",
        {"action": "keep", "note": "Within guidelines"},
        format="json",
    )
    assert keep.json()["resolution"] == "Kept: Within guidelines"
    assert ServiceReview.objects.get(pk=review.pk).hidden is False


@pytest.mark.django_db
def test_booking_issues_staff_cancellation_and_completion_reversal(staff, django_user_model):
    call_command("seed_services")
    support, ops, _ = staff
    customer = django_user_model.objects.create_user(username="issue-customer")
    booking = make_booking(customer)
    issues = f"/api/bookings/{booking.pk}/issues/"
    raised = as_user(customer).post(
        issues, {"kind": "wrong_status", "description": "Provider never replied."}, format="json"
    )
    assert raised.status_code == 201
    duplicate = as_user(customer).post(
        issues, {"kind": "other", "description": "Again"}, format="json"
    )
    assert duplicate.status_code == 409
    stranger = django_user_model.objects.create_user(username="issue-stranger")
    assert as_user(stranger).get(issues).status_code == 404

    queue = support.get(f"{BASE}/bookings/").json()
    assert [row["id"] for row in queue] == [booking.pk]
    assert "notes" not in queue[0]
    assert "Private gate code" not in json.dumps(queue)
    assert queue[0]["staff_actions"] == ["cancel"]

    action = f"{BASE}/bookings/{booking.pk}/action/"
    assert support.post(action, {"action": "cancel", "note": "x"}, format="json").status_code == 403
    cancelled = ops.post(
        action, {"action": "cancel", "note": "Provider unreachable for 48h"}, format="json"
    )
    assert cancelled.json()["status"] == "cancelled"
    event = BookingEvent.objects.filter(booking=booking).last()
    assert (event.action, event.note, event.actor.username) == (
        "staff_cancel",
        "Provider unreachable for 48h",
        "ops",
    )
    resolved = ops.post(
        action,
        {"action": "resolve_issue", "issue": raised.json()["id"], "note": "Cancelled for you"},
        format="json",
    )
    assert resolved.json()["issues"][0]["resolved_by"] == "ops"
    assert as_user(customer).get(issues).json()[0]["resolution"] == "Cancelled for you"

    finished = make_booking(customer, status=Booking.Status.COMPLETED, days=-2)
    ServiceReview.objects.create(booking=finished, rating=5)
    public = "/api/services/spoke-house-cleaning/reviews/"
    Listing.objects.filter(slug="spoke-house-cleaning").update(published=True)
    assert APIClient().get(public).json()["count"] == 1
    reopened = ops.post(
        f"{BASE}/bookings/{finished.pk}/action/",
        {"action": "reverse_completion", "note": "Customer says the bike was never collected"},
        format="json",
    )
    assert reopened.json()["status"] == "confirmed"
    assert APIClient().get(public).json()["count"] == 0
    assert ServiceReview.objects.filter(booking=finished).exists()


@pytest.mark.django_db
def test_payment_queue_surfaces_refunds_due_and_journal_drift(staff, django_user_model):
    call_command("seed_services")
    support, _, _ = staff
    customer = django_user_model.objects.create_user(username="payment-queue")
    cancelled = make_booking(customer, status=Booking.Status.CANCELLED)
    paid = ServicePayment.objects.create(booking=cancelled, captured_cents=4500)
    ServicePaymentEvent.objects.create(
        payment=paid, actor=customer, key=uuid4(), action="charge", amount_cents=4500
    )
    healthy = make_booking(customer, days=3)
    fine = ServicePayment.objects.create(booking=healthy, captured_cents=4500)
    ServicePaymentEvent.objects.create(
        payment=fine, actor=customer, key=uuid4(), action="charge", amount_cents=4500
    )

    rows = support.get(f"{BASE}/payments/").json()
    assert [(row["booking"], row["refund_due"]) for row in rows] == [(cancelled.pk, True)]
    assert rows[0]["suggested_refund_cents"] == 4500
    assert rows[0]["problems"] == []

    ServicePayment.objects.filter(pk=fine.pk).update(captured_cents=5000)
    drift = {row["booking"]: row for row in support.get(f"{BASE}/payments/").json()}
    assert drift[healthy.pk]["problems"] == [
        "Captured 5000¢ but the journal records 4500¢ of charges."
    ]
    assert len(support.get(f"{BASE}/payments/", {"queue": "all"}).json()) == 2
    assert support.get(f"{BASE}/summary/").json()["payments"] == 2
    with pytest.raises(Exception, match="Journal mismatch"):
        call_command("reconcile_service_payments")


def signed(settings, event):
    payload = json.dumps(event)
    timestamp = int(timezone.now().timestamp())
    signature = hmac.new(
        settings.SERVICE_STRIPE_WEBHOOK_SECRET.encode(),
        f"{timestamp}.{payload}".encode(),
        hashlib.sha256,
    ).hexdigest()
    return payload, f"t={timestamp},v1={signature}"


@pytest.mark.django_db
def test_webhooks_record_failures_reversals_and_ignore_redelivery(settings, django_user_model):
    call_command("seed_services")
    settings.SERVICE_STRIPE_WEBHOOK_SECRET = "whsec_local_fixture"
    customer = django_user_model.objects.create_user(username="webhook-customer")
    unpaid = ServicePayment.objects.create(
        booking=make_booking(customer), captured_cents=0, stripe_session_id="cs_test_expired"
    )
    payout = ServicePayment.objects.create(
        booking=make_booking(customer, status=Booking.Status.COMPLETED, days=-1),
        captured_cents=4500,
        platform_fee_cents=450,
        paid_out_cents=4050,
        payout_status="paid",
        stripe_intent_id="pi_test_paid",
        stripe_transfer_id="tr_test_reversed",
    )
    client = APIClient()

    def deliver(event):
        payload, signature = signed(settings, event)
        return client.post(
            "/api/services/stripe-webhook/",
            payload,
            content_type="application/json",
            HTTP_STRIPE_SIGNATURE=signature,
        )

    expired = {
        "id": "evt_expired",
        "object": "event",
        "type": "checkout.session.expired",
        "livemode": False,
        "data": {"object": {"object": "checkout.session", "id": "cs_test_expired"}},
    }
    assert deliver(expired).status_code == 204
    unpaid.refresh_from_db()
    assert "expired" in unpaid.charge_failure
    unpaid.charge_failure = ""
    unpaid.save()
    assert deliver(expired).status_code == 204
    unpaid.refresh_from_db()
    assert unpaid.charge_failure == ""
    assert ProcessorEvent.objects.filter(stripe_id="evt_expired").count() == 1

    reversal = {
        "id": "evt_reversed",
        "object": "event",
        "type": "transfer.reversed",
        "livemode": False,
        "data": {
            "object": {
                "object": "transfer",
                "id": "tr_test_reversed",
                "livemode": False,
                "amount_reversed": 4050,
            }
        },
    }
    assert deliver(reversal).status_code == 204
    assert deliver({**reversal, "id": "evt_reversed_again"}).status_code == 204
    payout.refresh_from_db()
    assert (payout.paid_out_cents, payout.payout_status) == (0, "reversed")
    assert payout.transactions.filter(action="reversal").count() == 1


@pytest.mark.django_db
def test_booking_admin_hides_customer_notes(admin_client, django_user_model):
    call_command("seed_services")
    booking = make_booking(django_user_model.objects.create_user(username="admin-privacy"))
    page = admin_client.get(f"/admin/services/booking/{booking.pk}/change/")
    assert page.status_code == 200
    assert b"Private gate code" not in page.content
