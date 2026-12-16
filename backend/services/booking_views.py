import re
from datetime import date, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .availability import occupied_interval, resource_slots, slots
from .models import (
    Booking,
    BookingEvent,
    BookingNotification,
    CalendarDay,
    Listing,
    Provider,
    ProviderMembership,
)
from .notifications import record_event
from .permissions import can_view
from .views import PublicListingView


class Conflict(APIException):
    """A 409 with a stable machine-readable code.

    Codes: ``stale_version`` (someone else changed the record), ``slot_unavailable``,
    ``invalid_state`` (the action is not allowed now), ``idempotency_conflict`` and
    ``affects_appointments``.
    """

    status_code = 409
    default_detail = "This appointment or calendar has changed. Refresh and try again."
    default_code = "stale_version"

    def __init__(self, detail=None, code=None, details=None):
        if code is None:
            code = "stale_version" if detail is None else "invalid_state"
        self.details = details
        super().__init__(detail, code)


def slot_conflict():
    return Conflict("That time is no longer available. Choose another time.", "slot_unavailable")


class SlotRange(serializers.Serializer):
    first = serializers.DateField()
    last = serializers.DateField()

    def validate(self, attrs):
        today = timezone.now().date()
        if not (
            today - timedelta(days=1)
            <= attrs["first"]
            <= attrs["last"]
            <= today + timedelta(days=366)
        ):
            raise ValidationError("Choose dates within the upcoming year.")
        if not 0 <= (attrs["last"] - attrs["first"]).days < 31:
            raise ValidationError("Choose a range of up to 31 dates.")
        return attrs


class SlotResponse(serializers.Serializer):
    timezone = serializers.CharField()
    starts = serializers.ListField(child=serializers.DateTimeField())


class AvailabilityView(PublicListingView, APIView):
    permission_classes = [AllowAny]

    @extend_schema(parameters=[SlotRange], responses=SlotResponse)
    def get(self, request, slug):
        listing = get_object_or_404(self.queryset, slug=slug)
        form = SlotRange(data=request.query_params)
        form.is_valid(raise_exception=True)
        return Response(
            SlotResponse(
                {
                    "timezone": listing.provider.timezone,
                    "starts": slots(listing, **form.validated_data),
                }
            ).data
        )


class CalendarWindow(serializers.ListField):
    child = serializers.IntegerField(min_value=0, max_value=1440)
    min_length = 2
    max_length = 2


class CalendarWrite(serializers.Serializer):
    key = serializers.CharField(max_length=10)
    windows = serializers.ListField(child=CalendarWindow(), max_length=12, allow_empty=True)
    version = serializers.IntegerField(min_value=1)
    inherit = serializers.BooleanField(default=False)
    keep_affected = serializers.BooleanField(
        default=False,
        help_text="Save even though confirmed appointments fall outside the new hours. "
        "Those appointments stay booked.",
    )

    def validate(self, attrs):
        key = attrs["key"]
        if not re.fullmatch("[0-6]", key):
            serializers.DateField().run_validation(key)
        windows = sorted(attrs["windows"])
        if any(start >= end for start, end in windows) or any(
            left[1] > right[0] for left, right in zip(windows, windows[1:], strict=False)
        ):
            raise ValidationError("Calendar windows must be positive and cannot overlap.")
        attrs["windows"] = windows
        return attrs


class CalendarSnapshot(serializers.Serializer):
    timezone = serializers.CharField()
    version = serializers.IntegerField()
    days = serializers.DictField(child=serializers.ListField(child=CalendarWindow()))


def membership_role(user, provider):
    if not user.is_authenticated:
        return None
    return (
        provider.memberships.filter(user=user).values_list("role", flat=True).first()
        if provider
        else None
    )


def provider_for(user, slug, lock=False, roles=None):
    members = ProviderMembership.objects.filter(user=user)
    if roles is not None:
        members = members.filter(role__in=roles)
    ids = members.values("provider_id")
    providers = Provider.objects.select_for_update() if lock else Provider.objects.all()
    return get_object_or_404(providers.filter(pk__in=ids), slug=slug)


def calendar_snapshot(provider):
    return CalendarSnapshot(
        {
            "timezone": provider.timezone,
            "version": provider.calendar_version,
            "days": dict(provider.calendar_days.values_list("key", "windows")),
        }
    ).data


class ProviderSummary(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()

    def get_role(self, provider) -> str:
        return membership_role(self.context["user"], provider) or ""

    class Meta:
        model = Provider
        fields = ("slug", "name", "role")


class ProvidersView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=ProviderSummary(many=True))
    def get(self, request):
        providers = Provider.objects.filter(memberships__user=request.user).order_by("name")
        return Response(ProviderSummary(providers, many=True, context={"user": request.user}).data)


def _local_minutes(instant, zone):
    local = instant.astimezone(zone)
    return local.date(), local.hour * 60 + local.minute


def affected_appointments(provider, key, windows, staff_calendar=None):
    """Confirmed future appointments on ``key`` that the new hours no longer cover.

    Without ``staff_calendar`` this checks the shared workshop calendar; with one it checks
    appointments assigned to that team member.
    """
    zone = ZoneInfo(provider.timezone)
    # A date override wins over the weekday template, so weekday edits skip those dates.
    overrides = set(
        provider.calendar_days.exclude(key__in=list("0123456")).values_list("key", flat=True)
    )
    if staff_calendar is not None:
        overrides |= {day for day in staff_calendar.windows if len(day) == 10}
    affected = []
    upcoming = Booking.objects.filter(
        provider=provider,
        staff_calendar=staff_calendar,
        status=Booking.Status.CONFIRMED,
        start__gt=timezone.now(),
    ).order_by("start")
    for booking in upcoming:
        day, begin = _local_minutes(booking.occupied_start, zone)
        end_day, end = _local_minutes(booking.occupied_end, zone)
        if day.isoformat() != key and not (
            key == str(day.weekday()) and day.isoformat() not in overrides
        ):
            continue
        if end_day != day:
            end = 1440
        if not any(opening <= begin and end <= closing for opening, closing in windows):
            affected.append(booking.pk)
    return affected


class CalendarView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=CalendarSnapshot)
    def get(self, request, slug):
        return Response(calendar_snapshot(provider_for(request.user, slug)))

    @extend_schema(request=CalendarWrite, responses=CalendarSnapshot)
    @transaction.atomic
    def put(self, request, slug):
        form = CalendarWrite(data=request.data)
        form.is_valid(raise_exception=True)
        provider = provider_for(
            request.user, slug, lock=True, roles=ProviderMembership.CALENDAR_ROLES
        )
        data = form.validated_data
        if provider.calendar_version != data["version"]:
            raise Conflict()
        if not data["inherit"]:
            new_windows = data["windows"]
        elif len(data["key"]) == 10:
            weekday = str(date.fromisoformat(data["key"]).weekday())
            new_windows = dict(provider.calendar_days.values_list("key", "windows")).get(
                weekday, []
            )
        else:
            new_windows = []
        affected = affected_appointments(provider, data["key"], new_windows)
        if affected and not data["keep_affected"]:
            raise Conflict(
                f"{len(affected)} confirmed appointment(s) fall outside these hours. "
                "Save anyway to keep them booked, or reschedule them first.",
                "affects_appointments",
                {"bookings": affected},
            )
        if data["inherit"]:
            CalendarDay.objects.filter(provider=provider, key=data["key"]).delete()
        else:
            CalendarDay.objects.update_or_create(
                provider=provider,
                key=data["key"],
                defaults={"windows": data["windows"]},
            )
        provider.calendar_version += 1
        provider.save(update_fields=["calendar_version"])
        return Response(calendar_snapshot(provider))


class EventSummary(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    delivery = serializers.SerializerMethodField(
        help_text="Email status of this update for the viewer, or null when they were not "
        "notified (for example, they made the change)."
    )

    class Meta:
        model = BookingEvent
        fields = ("id", "action", "created_at", "delivery")

    @extend_schema_field(
        serializers.ChoiceField(choices=BookingNotification.Status.choices, allow_null=True)
    )
    def get_delivery(self, event):
        user = self.context.get("user")
        if user is None or not user.is_authenticated:
            return None
        for notification in event.bookingnotification_set.all():
            if notification.recipient_id == user.pk:
                return notification.status
        return None


class AppointmentReview(serializers.Serializer):
    id = serializers.IntegerField()
    rating = serializers.IntegerField()
    comment = serializers.CharField(allow_blank=True)


class BookingPayment(serializers.Serializer):
    processor_checkout = serializers.SerializerMethodField()
    latest_refund_status = serializers.SerializerMethodField()

    def get_latest_refund_status(self, payment) -> str | None:
        return payment.processor_refunds.order_by("-pk").values_list("status", flat=True).first()

    def get_processor_checkout(self, payment) -> bool:
        return bool(payment.stripe_session_id)

    captured_cents = serializers.IntegerField()
    refunded_cents = serializers.IntegerField()
    platform_fee_cents = serializers.IntegerField()
    paid_out_cents = serializers.IntegerField()
    payout_status = serializers.CharField()
    charge_failure = serializers.CharField()


class RebookOption(serializers.Serializer):
    slug = serializers.CharField(allow_null=True)
    available = serializers.BooleanField()
    in_home = serializers.BooleanField()
    price_cents = serializers.IntegerField()
    price_changed = serializers.BooleanField()


CANCEL_REASONS = ("schedule", "no_longer_needed", "provider_unavailable", "other")


def cancel_cutoff(booking):
    return booking.start - timedelta(hours=booking.cancellation_hours)


def allowed_actions(booking, user, role, now=None):
    """The actions this viewer may take right now. The action endpoint enforces the same rules."""
    now = now or timezone.now()
    customer = booking.customer_id == user.pk
    member = role is not None
    pending = booking.status == Booking.Status.REQUESTED and booking.deadline > now
    confirmed = booking.status == Booking.Status.CONFIRMED
    upcoming = booking.start > now
    proposal = bool(booking.proposed_deadline and booking.proposed_deadline > now)
    actions = []
    if member and pending:
        actions += ["confirm", "decline"]
    if member and (pending or confirmed) and upcoming:
        actions += ["propose", "cancel"]
    if customer and upcoming and (pending or (confirmed and now <= cancel_cutoff(booking))):
        actions.append("cancel")
    if customer and (pending or confirmed) and proposal:
        actions += ["accept", "reject"]
    if member and confirmed and booking.end <= now:
        actions.append("complete")
    return list(dict.fromkeys(actions))


class BookingSummary(serializers.ModelSerializer):
    """One appointment as seen by ``context["user"]``.

    Pass ``context={"user": ..., "roles": {provider_id: role}}``. Payment amounts are only
    shown to the customer and to finance roles. The service address and instructions are only
    shown to the customer and, once the appointment is confirmed, to the provider team.
    """

    stripe_checkout_enabled = serializers.SerializerMethodField()

    def get_stripe_checkout_enabled(self, booking) -> bool:
        return settings.SERVICE_STRIPE_TEST_KEY.startswith(("sk_test_", "rk_test_"))

    payment = serializers.SerializerMethodField()
    review = serializers.SerializerMethodField()
    allowed_actions = serializers.SerializerMethodField()
    viewer = serializers.SerializerMethodField()
    service_address = serializers.SerializerMethodField()
    instructions = serializers.SerializerMethodField()
    cancel_by = serializers.SerializerMethodField()

    def _role(self, booking):
        roles = self.context.get("roles")
        if roles is None:
            user = self.context.get("user")
            return membership_role(user, booking.provider) if user else None
        return roles.get(booking.provider_id)

    def _is_customer(self, booking):
        user = self.context.get("user")
        return bool(user and booking.customer_id == user.pk)

    @extend_schema_field(BookingPayment(allow_null=True))
    def get_payment(self, booking):
        payment = getattr(booking, "payment", None)
        if payment is None:
            return None
        if self._is_customer(booking) or self._role(booking) in ProviderMembership.FINANCE_ROLES:
            return BookingPayment(payment).data
        if can_view(self.context.get("user")):
            return BookingPayment(payment).data
        return None

    @extend_schema_field(AppointmentReview(allow_null=True))
    def get_review(self, booking):
        review = getattr(booking, "review", None)
        if review and not review.removed:
            return AppointmentReview(review).data
        return None

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_allowed_actions(self, booking):
        user = self.context.get("user")
        if not user:
            return []
        return allowed_actions(booking, user, self._role(booking))

    @extend_schema_field(serializers.ChoiceField(choices=("customer", "provider", "staff")))
    def get_viewer(self, booking):
        if self._is_customer(booking):
            return "customer"
        return "provider" if self._role(booking) else "staff"

    def _shares_private_details(self, booking):
        if self._is_customer(booking):
            return True
        return bool(self._role(booking)) and booking.status in (
            Booking.Status.CONFIRMED,
            Booking.Status.COMPLETED,
        )

    def get_service_address(self, booking) -> str:
        return booking.service_address if self._shares_private_details(booking) else ""

    def get_instructions(self, booking) -> str:
        if booking.status not in (Booking.Status.CONFIRMED, Booking.Status.COMPLETED):
            return ""
        return booking.instructions if self._shares_private_details(booking) else ""

    def get_cancel_by(self, booking) -> datetime:
        return cancel_cutoff(booking)

    events = EventSummary(many=True, read_only=True)
    id = serializers.IntegerField(read_only=True)
    version = serializers.IntegerField(read_only=True)
    provider_name = serializers.CharField(source="provider.name")
    staff_name = serializers.CharField(
        source="staff_calendar.membership.user.username", read_only=True, allow_null=True
    )
    rebook = serializers.SerializerMethodField()

    @extend_schema_field(RebookOption(allow_null=True))
    def get_rebook(self, booking):
        if booking.status != Booking.Status.COMPLETED or not self._is_customer(booking):
            return None
        listing = booking.listing
        available = listing.published and booking.provider.approved
        return RebookOption(
            {
                "slug": listing.slug if available and not booking.service_address else None,
                "available": available,
                "in_home": bool(booking.service_address),
                "price_cents": listing.price_cents,
                "price_changed": listing.price_cents != booking.price_cents,
            }
        ).data

    timezone = serializers.CharField(source="provider.timezone")
    in_home = serializers.SerializerMethodField()

    def get_in_home(self, booking) -> bool:
        return bool(booking.service_address)

    class Meta:
        model = Booking
        fields = (
            "id",
            "title",
            "scope",
            "exclusions",
            "provider_name",
            "rebook",
            "staff_name",
            "timezone",
            "price_cents",
            "status",
            "start",
            "end",
            "deadline",
            "cancellation_hours",
            "cancel_by",
            "notes",
            "version",
            "proposed_start",
            "proposed_deadline",
            "payment",
            "stripe_checkout_enabled",
            "service_address",
            "in_home",
            "instructions",
            "events",
            "review",
            "allowed_actions",
            "viewer",
        )


def snapshot_terms(listing, *, in_home=False):
    """Terms copied onto a booking so later listing edits never change an agreement."""
    return {
        "title": listing.title,
        "scope": listing.scope,
        "exclusions": listing.exclusions,
        "instructions": listing.arrival_instructions if in_home else listing.dropoff_instructions,
        "cancellation_hours": (
            listing.in_home_cancellation_hours if in_home else listing.cancellation_hours
        ),
        "price_cents": listing.price_cents,
        "duration_minutes": listing.duration_minutes,
        "buffer_before": listing.buffer_before,
        "buffer_after": listing.buffer_after,
    }


class NewBooking(serializers.Serializer):
    slug = serializers.SlugField()
    start = serializers.DateTimeField()
    notes = serializers.CharField(max_length=1000, allow_blank=True, default="")
    request_key = serializers.UUIDField()


def validate_slot(listing, start, booking=None):
    """Return the capacity resource for ``start`` or raise ``slot_unavailable``.

    A paused listing accepts no new requests, but its existing requests can still be
    confirmed or rescheduled. A paused provider can do neither.
    """
    day = start.astimezone(ZoneInfo(listing.provider.timezone)).date()
    if (listing.published or booking is not None) and listing.provider.approved:
        for resource, starts in resource_slots(listing, day, day, booking=booking).items():
            if start in starts:
                return resource
    raise slot_conflict()


class BookingsView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "service_write"

    @extend_schema(responses=BookingSummary(many=True))
    def get(self, request):
        return Response(
            BookingSummary(
                Booking.objects.filter(customer=request.user)
                .select_related(
                    "provider", "listing", "review", "payment", "staff_calendar__membership__user"
                )
                .prefetch_related("events__bookingnotification_set")
                .order_by("-start"),
                many=True,
                context={"user": request.user},
            ).data
        )

    @extend_schema(request=NewBooking, responses={201: BookingSummary})
    @transaction.atomic
    def post(self, request):
        form = NewBooking(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        # Serialize request keys for one customer even across different providers.
        type(request.user).objects.select_for_update().get(pk=request.user.pk)
        existing = (
            Booking.objects.filter(customer=request.user, request_key=data["request_key"])
            .select_related(
                "provider",
                "listing",
            )
            .first()
        )
        if existing:
            if (
                existing.listing.slug != data["slug"]
                or existing.requested_start != data["start"]
                or existing.notes != data["notes"]
            ):
                raise Conflict("This request key was already used.", "idempotency_conflict")
            return Response(
                BookingSummary(existing, context={"user": request.user}).data, status=201
            )
        listing = get_object_or_404(PublicListingView.queryset, slug=data["slug"])
        listing.provider = Provider.objects.select_for_update().get(pk=listing.provider_id)
        listing.refresh_from_db()
        start = data["start"]
        validate_slot(listing, start)
        end, left, right = occupied_interval(
            start, listing.duration_minutes, listing.buffer_before, listing.buffer_after
        )
        booking = Booking.objects.create(
            provider=listing.provider,
            listing=listing,
            customer=request.user,
            start=start,
            requested_start=start,
            end=end,
            occupied_start=left,
            occupied_end=right,
            deadline=min(start, timezone.now() + timedelta(hours=24)),
            notes=data["notes"],
            request_key=data["request_key"],
            **snapshot_terms(listing),
        )
        record_event(booking=booking, actor=request.user, action="request", version=1)
        return Response(BookingSummary(booking, context={"user": request.user}).data, status=201)


class ProviderBookingsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=BookingSummary(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        role = membership_role(request.user, provider)
        return Response(
            BookingSummary(
                Booking.objects.filter(provider=provider)
                .select_related(
                    "provider", "listing", "review", "payment", "staff_calendar__membership__user"
                )
                .prefetch_related("events__bookingnotification_set")
                .order_by("deadline"),
                many=True,
                context={"user": request.user, "roles": {provider.pk: role}},
            ).data
        )


class ActionWrite(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=("confirm", "decline", "cancel", "propose", "accept", "reject", "complete")
    )
    version = serializers.IntegerField(min_value=1)
    start = serializers.DateTimeField(required=False)
    reason = serializers.ChoiceField(choices=CANCEL_REASONS, required=False)
    key = serializers.UUIDField(
        required=False,
        help_text="Idempotency key. Retrying the same action with the same key returns the "
        "current appointment instead of failing.",
    )


class BookingActionView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "service_write"

    @extend_schema(request=ActionWrite, responses=BookingSummary)
    @transaction.atomic
    def post(self, request, pk):
        form = ActionWrite(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        visible = Booking.objects.filter(customer=request.user) | Booking.objects.filter(
            provider__memberships__user=request.user,
        )
        provider_id = get_object_or_404(
            visible.distinct().values_list("provider_id", flat=True), pk=pk
        )
        provider = Provider.objects.select_for_update().get(pk=provider_id)
        booking = get_object_or_404(Booking.objects.select_related("listing"), pk=pk)
        booking.provider = provider
        booking.listing.provider = provider
        role = membership_role(request.user, provider)
        context = {"user": request.user, "roles": {provider.pk: role}}
        action = data["action"]
        if key := data.get("key"):
            previous = BookingEvent.objects.filter(actor=request.user, key=key).first()
            if previous:
                if (
                    previous.booking_id != booking.pk
                    or previous.action != action
                    or previous.version != data["version"] + 1
                ):
                    raise Conflict("This action key was already used.", "idempotency_conflict")
                return Response(BookingSummary(booking, context=context).data)
        if booking.version != data["version"]:
            raise Conflict()
        now = timezone.now()
        if action not in allowed_actions(booking, request.user, role, now):
            raise Conflict("That action is unavailable for this appointment.")
        if action == "cancel" and role and booking.customer_id != request.user.pk:
            if not data.get("reason"):
                raise ValidationError({"reason": "Tell the customer why you are cancelling."})
        if action == "confirm":
            booking.staff_calendar_id = validate_slot(booking.listing, booking.start, booking)
            booking.status = Booking.Status.CONFIRMED
        elif action == "decline":
            booking.status = Booking.Status.DECLINED
        elif action == "cancel":
            booking.status = Booking.Status.CANCELLED
        elif action == "propose":
            start = data.get("start")
            if not start:
                raise ValidationError({"start": "Choose an alternate start."})
            if start == booking.start:
                raise ValidationError({"start": "Choose a different start."})
            validate_slot(booking.listing, start, booking)
            booking.proposed_start = start
            booking.proposed_deadline = min(
                start,
                booking.start,
                now + timedelta(hours=24),
                *([] if booking.status == Booking.Status.CONFIRMED else [booking.deadline]),
            )
        elif action == "accept":
            # Checked before anything changes: if the new time is gone, the current
            # reservation and proposal stay exactly as they were.
            booking.staff_calendar_id = validate_slot(
                booking.listing, booking.proposed_start, booking
            )
            booking.start = booking.proposed_start
            booking.end, booking.occupied_start, booking.occupied_end = occupied_interval(
                booking.start,
                booking.duration_minutes,
                booking.buffer_before,
                booking.buffer_after,
            )
            booking.status = Booking.Status.CONFIRMED
        elif action == "complete":
            booking.status = Booking.Status.COMPLETED
        if action != "propose":
            booking.proposed_start = None
            booking.proposed_deadline = None
        booking.version += 1
        booking.save()
        record_event(
            booking=booking,
            actor=request.user,
            action=action,
            reason=data.get("reason", "") if action == "cancel" else "",
            version=booking.version,
            key=data.get("key"),
        )
        return Response(BookingSummary(booking, context=context).data)


class AlternativesView(APIView):
    """Starts a provider can propose for an appointment, on the same grid customers see."""

    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[SlotRange], responses=SlotResponse)
    def get(self, request, pk):
        booking = get_object_or_404(
            Booking.objects.select_related("listing__provider", "provider"),
            pk=pk,
            provider__memberships__user=request.user,
        )
        form = SlotRange(data=request.query_params)
        form.is_valid(raise_exception=True)
        starts = [
            start
            for start in slots(booking.listing, **form.validated_data, booking=booking)
            if start != booking.start
        ]
        return Response(
            SlotResponse({"timezone": booking.provider.timezone, "starts": starts}).data
        )


class ProviderListingEditor(serializers.ModelSerializer):
    version = serializers.IntegerField(
        min_value=1, required=False, help_text="Required when editing. Rejects stale edits."
    )
    price_cents = serializers.IntegerField(min_value=100, max_value=10_000_000)

    class Meta:
        model = Listing
        fields = (
            "slug",
            "title",
            "category",
            "description",
            "scope",
            "exclusions",
            "dropoff_instructions",
            "arrival_instructions",
            "cancellation_hours",
            "in_home_cancellation_hours",
            "travel_minutes",
            "price_cents",
            "duration_minutes",
            "buffer_before",
            "buffer_after",
            "notice_minutes",
            "horizon_days",
            "offers_in_home",
            "published",
            "version",
        )
        read_only_fields = ("slug",)
        extra_kwargs = {
            "duration_minutes": {"min_value": 15, "max_value": 720},
            "buffer_before": {"max_value": 180},
            "buffer_after": {"max_value": 180},
            "horizon_days": {"min_value": 1, "max_value": 60},
            "cancellation_hours": {"max_value": 168},
            "in_home_cancellation_hours": {"max_value": 168},
            "travel_minutes": {"min_value": 15, "max_value": 120},
        }


def publish_problems(provider, values):
    """Everything that must be fixed before a listing can be published."""
    problems = []
    if not provider.approved:
        problems.append("Your workshop must be approved.")
    if not provider.coverage.exists():
        problems.append("Add at least one ZIP code you serve.")
    if not any(
        provider.calendar_days.filter(key__in=list("0123456")).values_list("windows", flat=True)
    ):
        problems.append("Set weekly hours.")
    if not values.get("scope", "").strip():
        problems.append("List what the service includes.")
    if not values.get("exclusions", "").strip():
        problems.append("List what the service does not include.")
    return problems


class ProviderListingsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=ProviderListingEditor(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        return Response(ProviderListingEditor(provider.listings.order_by("title"), many=True).data)

    @extend_schema(request=ProviderListingEditor, responses={201: ProviderListingEditor})
    @transaction.atomic
    def post(self, request, slug):
        provider = provider_for(
            request.user, slug, lock=True, roles=ProviderMembership.LISTING_ROLES
        )
        form = ProviderListingEditor(data=request.data)
        form.is_valid(raise_exception=True)
        form.validated_data.pop("version", None)
        form.save(provider=provider, slug=f"service-{uuid4().hex}", published=False)
        return Response(form.data, status=201)


class ProviderListingView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=ProviderListingEditor, responses=ProviderListingEditor)
    @transaction.atomic
    def patch(self, request, slug, listing_slug):
        provider = provider_for(
            request.user, slug, lock=True, roles=ProviderMembership.LISTING_ROLES
        )
        listing = get_object_or_404(provider.listings.select_for_update(), slug=listing_slug)
        form = ProviderListingEditor(listing, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        version = form.validated_data.pop("version", None)
        if version is None:
            raise ValidationError({"version": "Include the version you edited."})
        if version != listing.version:
            raise Conflict(
                "Someone else changed this listing. Reload it and try again.", "stale_version"
            )
        if form.validated_data.get("published", listing.published):
            values = {
                field: form.validated_data.get(field, getattr(listing, field))
                for field in ("scope", "exclusions")
            }
            if problems := publish_problems(provider, values):
                raise ValidationError({"published": problems})
        form.save(version=listing.version + 1)
        return Response(form.data)
