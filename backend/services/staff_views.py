"""Staff queues for the services marketplace.

Support staff (``view_marketplace_operations``) can read every queue. Operations staff
(``manage_marketplace_operations``) can also act. Every decision records the acting staff
member and a reason. Customer notes and addresses are never included here.
"""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .fees import suggested_refund
from .models import (
    Booking,
    BookingIssue,
    ListingReport,
    Provider,
    ProviderApplication,
    ServiceReviewReport,
)
from .notifications import record_event
from .onboarding import review_application
from .permissions import MarketplaceStaff
from .reconciliation import problems, refund_due, with_journal
from .worker_status import WORKER_STATES, worker_status

LIMIT = 100


class StaffEvent(serializers.Serializer):
    action = serializers.CharField()
    actor = serializers.CharField(allow_null=True)
    note = serializers.CharField(allow_blank=True)
    created_at = serializers.DateTimeField()


def username(user):
    return user.get_username() if user else None


class StaffQueue(APIView):
    permission_classes = [MarketplaceStaff]


# Applications --------------------------------------------------------------------------


class StaffApplication(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    applicant = serializers.CharField(source="applicant.username")
    categories = serializers.ListField(child=serializers.CharField())
    zip_codes = serializers.ListField(child=serializers.CharField())
    history = serializers.SerializerMethodField()

    @extend_schema_field(StaffEvent(many=True))
    def get_history(self, application):
        return [
            {
                "action": f"{event.status} (revision {event.revision})",
                "actor": username(event.actor),
                "note": event.reason,
                "created_at": event.created_at,
            }
            for event in application.applicationevent_set.select_related("actor").order_by("pk")
        ]

    class Meta:
        model = ProviderApplication
        fields = (
            "id",
            "applicant",
            "name",
            "neighborhood",
            "contact_email",
            "category",
            "categories",
            "operating_mode",
            "zip_codes",
            "status",
            "revision",
            "reason",
            "updated_at",
            "history",
        )


class ApplicationDecision(serializers.Serializer):
    decision = serializers.ChoiceField(choices=("approved", "returned", "rejected"))
    reason = serializers.CharField(max_length=2000, allow_blank=True, default="")


class StaffApplicationsView(StaffQueue):
    @extend_schema(
        parameters=[
            inline_serializer(
                "StaffApplicationFilter",
                {
                    "status": serializers.ChoiceField(
                        choices=ProviderApplication.Status.choices, required=False
                    )
                },
            )
        ],
        responses=StaffApplication(many=True),
    )
    def get(self, request):
        status = request.query_params.get("status", ProviderApplication.Status.SUBMITTED)
        applications = (
            ProviderApplication.objects.filter(status=status)
            .select_related("applicant")
            .order_by("updated_at")[:LIMIT]
        )
        return Response(StaffApplication(applications, many=True).data)


class StaffApplicationDecisionView(StaffQueue):
    @extend_schema(request=ApplicationDecision, responses=StaffApplication)
    def post(self, request, pk):
        form = ApplicationDecision(data=request.data)
        form.is_valid(raise_exception=True)
        get_object_or_404(ProviderApplication, pk=pk)
        try:
            review_application(
                pk, request.user, form.validated_data["decision"], form.validated_data["reason"]
            )
        except DjangoValidationError as error:
            raise Conflict(" ".join(error.messages)) from error
        return Response(StaffApplication(ProviderApplication.objects.get(pk=pk)).data)


# Reports -------------------------------------------------------------------------------


class StaffReport(serializers.Serializer):
    kind = serializers.ChoiceField(choices=("review", "listing"))
    id = serializers.IntegerField()
    subject = serializers.CharField()
    detail = serializers.CharField(allow_blank=True)
    visible = serializers.BooleanField(help_text="Whether the reported item is public now.")
    reason = serializers.CharField()
    reporter = serializers.CharField()
    created_at = serializers.DateTimeField()
    resolved_at = serializers.DateTimeField(allow_null=True)
    resolved_by = serializers.CharField(allow_null=True)
    resolution = serializers.CharField(allow_blank=True)


def review_report_row(report):
    review = report.review
    return {
        "kind": "review",
        "id": report.pk,
        "subject": f"{review.rating}/5 review of {review.booking.provider.name}",
        "detail": review.comment,
        "visible": not (review.hidden or review.removed),
        "reason": report.reason,
        "reporter": username(report.reporter),
        "created_at": report.created_at,
        "resolved_at": report.resolved_at,
        "resolved_by": username(report.resolved_by),
        "resolution": report.resolution,
    }


def listing_report_row(report):
    listing = report.listing
    return {
        "kind": "listing",
        "id": report.pk,
        "subject": f"{listing.title} · {listing.provider.name}",
        "detail": listing.description,
        "visible": listing.published and listing.provider.approved,
        "reason": report.reason,
        "reporter": username(report.reporter),
        "created_at": report.created_at,
        "resolved_at": report.resolved_at,
        "resolved_by": username(report.resolved_by),
        "resolution": report.resolution,
    }


class ReportResolution(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=("hide", "keep"),
        help_text="hide removes the review or pauses the listing; keep leaves it public.",
    )
    note = serializers.CharField(max_length=400)


class StaffReportsView(StaffQueue):
    @extend_schema(
        parameters=[
            inline_serializer(
                "StaffReportFilter",
                {"status": serializers.ChoiceField(choices=("open", "resolved"), required=False)},
            )
        ],
        responses=StaffReport(many=True),
    )
    def get(self, request):
        open_only = request.query_params.get("status", "open") == "open"
        reviews = ServiceReviewReport.objects.select_related(
            "review__booking__provider", "reporter", "resolved_by"
        )
        listings = ListingReport.objects.select_related(
            "listing__provider", "reporter", "resolved_by"
        )
        reviews = reviews.filter(resolved_at__isnull=open_only)
        listings = listings.filter(resolved_at__isnull=open_only)
        rows = [review_report_row(report) for report in reviews.order_by("created_at")[:LIMIT]]
        rows += [listing_report_row(report) for report in listings.order_by("created_at")[:LIMIT]]
        rows.sort(key=lambda row: row["created_at"])
        return Response(StaffReport(rows, many=True).data)


class StaffReportResolveView(StaffQueue):
    @extend_schema(request=ReportResolution, responses=StaffReport)
    @transaction.atomic
    def post(self, request, kind, pk):
        form = ReportResolution(data=request.data)
        form.is_valid(raise_exception=True)
        action, note = form.validated_data["action"], form.validated_data["note"]
        model = ServiceReviewReport if kind == "review" else ListingReport
        report = get_object_or_404(model.objects.select_for_update(), pk=pk)
        if report.resolved_at:
            raise Conflict("This report was already resolved.")
        if kind == "review":
            review = report.review
            if action == "hide" and not review.hidden:
                review.hidden = True
                review.moderation_reason = note
                review.save(update_fields=["hidden", "moderation_reason", "updated_at"])
        elif action == "hide":
            listing = report.listing
            if listing.published:
                listing.published = False
                listing.version += 1
                listing.save(update_fields=["published", "version"])
        report.resolved_at = timezone.now()
        report.resolved_by = request.user
        report.resolution = f"{'Hidden' if action == 'hide' else 'Kept'}: {note}"
        report.save(update_fields=["resolved_at", "resolved_by", "resolution"])
        if kind == "review":
            # Close duplicate reports about the same review with the same decision.
            ServiceReviewReport.objects.filter(
                review=report.review, resolved_at__isnull=True
            ).update(
                resolved_at=report.resolved_at,
                resolved_by=request.user,
                resolution=report.resolution,
            )
            return Response(StaffReport(review_report_row(report)).data)
        ListingReport.objects.filter(listing=report.listing, resolved_at__isnull=True).update(
            resolved_at=report.resolved_at, resolved_by=request.user, resolution=report.resolution
        )
        return Response(StaffReport(listing_report_row(report)).data)


# Appointments --------------------------------------------------------------------------


class StaffIssue(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    reporter = serializers.CharField(source="reporter.username")
    resolved_by = serializers.CharField(source="resolved_by.username", allow_null=True)

    class Meta:
        model = BookingIssue
        fields = (
            "id",
            "kind",
            "description",
            "reporter",
            "created_at",
            "resolved_at",
            "resolved_by",
            "resolution",
        )


class StaffBooking(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    provider_name = serializers.CharField(source="provider.name")
    customer = serializers.CharField(source="customer.username")
    timezone = serializers.CharField(source="provider.timezone")
    in_home = serializers.SerializerMethodField()
    issues = StaffIssue(many=True)
    history = serializers.SerializerMethodField()
    staff_actions = serializers.SerializerMethodField()

    def get_in_home(self, booking) -> bool:
        return bool(booking.service_address)

    @extend_schema_field(StaffEvent(many=True))
    def get_history(self, booking):
        return [
            {
                "action": event.action,
                "actor": username(event.actor),
                "note": event.note or event.reason,
                "created_at": event.created_at,
            }
            for event in booking.events.all()
        ]

    @extend_schema_field(
        serializers.ListField(
            child=serializers.ChoiceField(choices=("cancel", "reverse_completion"))
        )
    )
    def get_staff_actions(self, booking):
        actions = []
        if booking.status in (Booking.Status.REQUESTED, Booking.Status.CONFIRMED):
            actions.append("cancel")
        if booking.status == Booking.Status.COMPLETED:
            actions.append("reverse_completion")
        return actions

    class Meta:
        model = Booking
        fields = (
            "id",
            "title",
            "provider_name",
            "customer",
            "status",
            "start",
            "timezone",
            "price_cents",
            "in_home",
            "issues",
            "history",
            "staff_actions",
        )


class StaffBookingAction(serializers.Serializer):
    action = serializers.ChoiceField(choices=("cancel", "reverse_completion", "resolve_issue"))
    note = serializers.CharField(max_length=400)
    issue = serializers.IntegerField(required=False)


def staff_bookings():
    return Booking.objects.select_related("provider", "customer").prefetch_related(
        "issues__reporter", "issues__resolved_by", "events__actor"
    )


class StaffBookingsView(StaffQueue):
    @extend_schema(
        parameters=[
            inline_serializer(
                "StaffBookingFilter",
                {
                    "queue": serializers.ChoiceField(choices=("issues", "all"), required=False),
                    "status": serializers.ChoiceField(
                        choices=Booking.Status.choices, required=False
                    ),
                    "q": serializers.CharField(required=False),
                },
            )
        ],
        responses=StaffBooking(many=True),
    )
    def get(self, request):
        bookings = staff_bookings()
        if request.query_params.get("queue", "issues") == "issues":
            bookings = bookings.filter(issues__resolved_at__isnull=True, issues__isnull=False)
        if status := request.query_params.get("status"):
            bookings = bookings.filter(status=status)
        if query := request.query_params.get("q", "").strip():
            filters = Q(provider__name__icontains=query) | Q(customer__username__iexact=query)
            if query.isdigit():
                filters |= Q(pk=int(query))
            bookings = bookings.filter(filters)
        return Response(
            StaffBooking(bookings.distinct().order_by("-start")[:LIMIT], many=True).data
        )


class StaffBookingActionView(StaffQueue):
    @extend_schema(request=StaffBookingAction, responses=StaffBooking)
    @transaction.atomic
    def post(self, request, pk):
        form = StaffBookingAction(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        provider_id = get_object_or_404(
            Booking.objects.values_list("provider_id", flat=True), pk=pk
        )
        Provider.objects.select_for_update().get(pk=provider_id)
        booking = Booking.objects.select_related("provider").get(pk=pk)
        action = data["action"]
        if action == "resolve_issue":
            issue = get_object_or_404(
                booking.issues.select_for_update(), pk=data.get("issue"), resolved_at__isnull=True
            )
            issue.resolved_at = timezone.now()
            issue.resolved_by = request.user
            issue.resolution = data["note"]
            issue.save(update_fields=["resolved_at", "resolved_by", "resolution"])
        elif action == "cancel":
            if booking.status not in (Booking.Status.REQUESTED, Booking.Status.CONFIRMED):
                raise Conflict("Only requested or confirmed appointments can be cancelled.")
            booking.status = Booking.Status.CANCELLED
            booking.proposed_start = booking.proposed_deadline = None
        else:
            if booking.status != Booking.Status.COMPLETED:
                raise Conflict("Only completed appointments can be reopened.")
            # The review drops out of public results because they only count completed work.
            booking.status = Booking.Status.CONFIRMED
        if action != "resolve_issue":
            booking.version += 1
            booking.save()
            record_event(
                booking=booking,
                actor=request.user,
                action=f"staff_{action}",
                note=data["note"],
            )
        return Response(StaffBooking(staff_bookings().get(pk=pk)).data)


# Payments ------------------------------------------------------------------------------


class StaffPayment(serializers.Serializer):
    booking = serializers.IntegerField(source="booking_id")
    title = serializers.CharField(source="booking.title")
    provider_name = serializers.CharField(source="booking.provider.name")
    booking_status = serializers.CharField(source="booking.status")
    processor = serializers.SerializerMethodField()
    captured_cents = serializers.IntegerField()
    refunded_cents = serializers.IntegerField()
    platform_fee_cents = serializers.IntegerField()
    paid_out_cents = serializers.IntegerField()
    payout_status = serializers.CharField()
    refund_due = serializers.SerializerMethodField()
    suggested_refund_cents = serializers.SerializerMethodField()
    latest_refund_status = serializers.SerializerMethodField()

    def get_suggested_refund_cents(self, payment) -> int:
        return suggested_refund(payment)

    def get_latest_refund_status(self, payment) -> str | None:
        rows = sorted(payment.processor_refunds.all(), key=lambda row: row.pk)
        return rows[-1].status if rows else None

    problems = serializers.SerializerMethodField()
    journal = serializers.SerializerMethodField()

    def get_processor(self, payment) -> bool:
        return bool(payment.stripe_session_id)

    def get_refund_due(self, payment) -> bool:
        return refund_due(payment)

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_problems(self, payment):
        return problems(payment)

    @extend_schema_field(StaffEvent(many=True))
    def get_journal(self, payment):
        return [
            {
                "action": f"{row.action} {row.amount_cents}¢",
                "actor": username(row.actor),
                "note": row.note,
                "created_at": row.created_at,
            }
            for row in payment.transactions.select_related("actor").order_by("pk")
        ]


class StaffPaymentsView(StaffQueue):
    @extend_schema(
        parameters=[
            inline_serializer(
                "StaffPaymentFilter",
                {"queue": serializers.ChoiceField(choices=("attention", "all"), required=False)},
            )
        ],
        responses=StaffPayment(many=True),
    )
    def get(self, request):
        payments = (
            with_journal()
            .select_related("booking__provider")
            .prefetch_related("processor_refunds")
            .order_by("-pk")
        )
        rows = list(payments[: LIMIT * 5])
        if request.query_params.get("queue", "attention") == "attention":
            rows = [payment for payment in rows if refund_due(payment) or problems(payment)]
        return Response(StaffPayment(rows[:LIMIT], many=True).data)


class WorkerState(serializers.Serializer):
    state = serializers.ChoiceField(choices=WORKER_STATES)
    last_run_at = serializers.DateTimeField(allow_null=True)
    last_success_at = serializers.DateTimeField(allow_null=True)
    last_error = serializers.CharField(allow_blank=True)
    queued_notifications = serializers.IntegerField()
    failed_notifications = serializers.IntegerField()


class StaffSummary(serializers.Serializer):
    worker = WorkerState()
    applications = serializers.IntegerField()
    reports = serializers.IntegerField()
    issues = serializers.IntegerField()
    payments = serializers.IntegerField()
    can_manage = serializers.BooleanField()


class StaffSummaryView(StaffQueue):
    @extend_schema(responses=StaffSummary)
    def get(self, request):
        from .permissions import can_manage

        payments = with_journal().select_related("booking").prefetch_related("processor_refunds")
        return Response(
            {
                "applications": ProviderApplication.objects.filter(
                    status=ProviderApplication.Status.SUBMITTED
                ).count(),
                "reports": ServiceReviewReport.objects.filter(resolved_at__isnull=True).count()
                + ListingReport.objects.filter(resolved_at__isnull=True).count(),
                "issues": BookingIssue.objects.filter(resolved_at__isnull=True).count(),
                "payments": sum(
                    1 for payment in payments if refund_due(payment) or problems(payment)
                ),
                "can_manage": can_manage(request.user),
                "worker": worker_status(),
            }
        )
