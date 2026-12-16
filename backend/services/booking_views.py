import re
from datetime import timedelta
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
from .models import Booking, BookingEvent, CalendarDay, Listing, Provider, ProviderMembership
from .notifications import record_event
from .views import PublicListingView


class Conflict(APIException):
    status_code = 409
    default_detail = "This appointment or calendar has changed. Refresh and try again."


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
    class Meta:
        model = Provider
        fields = ("slug", "name")


class ProvidersView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=ProviderSummary(many=True))
    def get(self, request):
        providers = Provider.objects.filter(memberships__user=request.user).order_by("name")
        return Response(ProviderSummary(providers, many=True).data)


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
        provider = provider_for(request.user, slug, lock=True)
        data = form.validated_data
        if provider.calendar_version != data["version"]:
            raise Conflict()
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

    class Meta:
        model = BookingEvent
        fields = ("id", "action", "created_at")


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
    paid_out_cents = serializers.IntegerField()


class BookingSummary(serializers.ModelSerializer):
    stripe_checkout_enabled = serializers.SerializerMethodField()

    def get_stripe_checkout_enabled(self, booking) -> bool:
        return settings.SERVICE_STRIPE_TEST_KEY.startswith(("sk_test_", "rk_test_"))

    payment = BookingPayment(read_only=True, allow_null=True)
    review = serializers.SerializerMethodField()

    @extend_schema_field(AppointmentReview(allow_null=True))
    def get_review(self, booking):
        review = getattr(booking, "review", None)
        if review and not review.removed:
            return AppointmentReview(review).data
        return None

    events = EventSummary(many=True, read_only=True)
    id = serializers.IntegerField(read_only=True)
    version = serializers.IntegerField(read_only=True)
    provider_name = serializers.CharField(source="provider.name")
    staff_name = serializers.CharField(
        source="staff_calendar.membership.user.username", read_only=True, allow_null=True
    )
    rebook_slug = serializers.SerializerMethodField()

    def get_rebook_slug(self, booking) -> str | None:
        if (
            booking.status == Booking.Status.COMPLETED
            and not booking.service_address
            and booking.listing.published
            and booking.provider.approved
        ):
            return booking.listing.slug
        return None

    timezone = serializers.CharField(source="provider.timezone")

    class Meta:
        model = Booking
        fields = (
            "id",
            "title",
            "scope",
            "provider_name",
            "rebook_slug",
            "staff_name",
            "timezone",
            "price_cents",
            "status",
            "start",
            "end",
            "deadline",
            "notes",
            "version",
            "proposed_start",
            "proposed_deadline",
            "payment",
            "stripe_checkout_enabled",
            "service_address",
            "events",
            "review",
        )


class NewBooking(serializers.Serializer):
    slug = serializers.SlugField()
    start = serializers.DateTimeField()
    notes = serializers.CharField(max_length=1000, allow_blank=True, default="")
    request_key = serializers.UUIDField()


def validate_slot(listing, start, booking=None):
    day = start.astimezone(ZoneInfo(listing.provider.timezone)).date()
    if listing.published and listing.provider.approved:
        for resource, starts in resource_slots(listing, day, day, booking=booking).items():
            if start in starts:
                return resource
    raise Conflict("That time is no longer available. Choose another time.")


class BookingsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=BookingSummary(many=True))
    def get(self, request):
        return Response(
            BookingSummary(
                Booking.objects.filter(customer=request.user)
                .select_related(
                    "provider", "listing", "review", "payment", "staff_calendar__membership__user"
                )
                .prefetch_related("events")
                .order_by("-start"),
                many=True,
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
                raise Conflict("This request key was already used.")
            return Response(BookingSummary(existing).data, status=201)
        listing = get_object_or_404(PublicListingView.queryset, slug=data["slug"])
        listing.provider = Provider.objects.select_for_update().get(pk=listing.provider_id)
        listing.refresh_from_db(
            fields=[
                "published",
                "duration_minutes",
                "buffer_before",
                "buffer_after",
                "notice_minutes",
                "horizon_days",
                "title",
                "scope",
                "price_cents",
            ]
        )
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
            title=listing.title,
            scope=listing.scope,
            price_cents=listing.price_cents,
            duration_minutes=listing.duration_minutes,
            buffer_before=listing.buffer_before,
            buffer_after=listing.buffer_after,
            notes=data["notes"],
            request_key=data["request_key"],
        )
        record_event(booking=booking, actor=request.user, action="request")
        return Response(BookingSummary(booking).data, status=201)


class ProviderBookingsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=BookingSummary(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        return Response(
            BookingSummary(
                Booking.objects.filter(provider=provider)
                .select_related(
                    "provider", "listing", "review", "payment", "staff_calendar__membership__user"
                )
                .prefetch_related("events")
                .order_by("deadline"),
                many=True,
            ).data
        )


class ActionWrite(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=("confirm", "decline", "cancel", "propose", "accept", "reject", "complete")
    )
    version = serializers.IntegerField(min_value=1)
    start = serializers.DateTimeField(required=False)
    reason = serializers.ChoiceField(
        choices=("schedule", "no_longer_needed", "provider_unavailable", "other"), required=False
    )


class BookingActionView(APIView):
    permission_classes = [IsAuthenticated]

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
        if booking.version != data["version"]:
            raise Conflict()
        owner = booking.customer_id == request.user.pk
        member = provider.memberships.filter(user=request.user).exists()
        now = timezone.now()
        pending = booking.status == Booking.Status.REQUESTED and booking.deadline > now
        confirmed = booking.status == Booking.Status.CONFIRMED
        action = data["action"]
        if member and pending and action == "confirm":
            booking.staff_calendar_id = validate_slot(booking.listing, booking.start, booking)
            booking.status = Booking.Status.CONFIRMED
        elif member and pending and action == "decline":
            booking.status = Booking.Status.DECLINED
        elif (
            (owner or member)
            and (pending or confirmed)
            and booking.start > now
            and action == "cancel"
        ):
            booking.status = Booking.Status.CANCELLED
        elif member and (pending or confirmed) and booking.start > now and action == "propose":
            start = data.get("start")
            if not start:
                raise ValidationError({"start": "Choose an alternate start."})
            validate_slot(booking.listing, start, booking)
            booking.proposed_start = start
            booking.proposed_deadline = min(
                start,
                booking.start,
                now + timedelta(hours=24),
                *([] if confirmed else [booking.deadline]),
            )
        elif (
            owner
            and (pending or confirmed)
            and booking.proposed_deadline
            and booking.proposed_deadline > now
            and action in ("accept", "reject")
        ):
            if action == "accept":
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
        elif member and confirmed and booking.end <= now and action == "complete":
            booking.status = Booking.Status.COMPLETED
        else:
            raise Conflict("That action is unavailable for this appointment.")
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
        )
        return Response(BookingSummary(booking).data)


class ProviderListingEditor(serializers.ModelSerializer):
    class Meta:
        model = Listing
        fields = (
            "slug",
            "title",
            "category",
            "description",
            "scope",
            "price_cents",
            "duration_minutes",
            "buffer_before",
            "buffer_after",
            "notice_minutes",
            "horizon_days",
            "offers_in_home",
            "published",
        )
        read_only_fields = ("slug",)
        extra_kwargs = {
            "duration_minutes": {"min_value": 15, "max_value": 720},
            "buffer_before": {"max_value": 180},
            "buffer_after": {"max_value": 180},
            "horizon_days": {"min_value": 1, "max_value": 60},
        }


class ProviderListingsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=ProviderListingEditor(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        return Response(ProviderListingEditor(provider.listings.order_by("title"), many=True).data)

    @extend_schema(request=ProviderListingEditor, responses={201: ProviderListingEditor})
    @transaction.atomic
    def post(self, request, slug):
        provider = provider_for(request.user, slug, lock=True, roles=("owner", "manager"))
        form = ProviderListingEditor(data=request.data)
        form.is_valid(raise_exception=True)
        form.save(provider=provider, slug=f"service-{uuid4().hex}", published=False)
        return Response(form.data, status=201)


class ProviderListingView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=ProviderListingEditor, responses=ProviderListingEditor)
    @transaction.atomic
    def patch(self, request, slug, listing_slug):
        provider = provider_for(request.user, slug, lock=True, roles=("owner", "manager"))
        listing = get_object_or_404(provider.listings, slug=listing_slug)
        form = ProviderListingEditor(listing, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        if form.validated_data.get("published", listing.published):
            if not provider.approved or not provider.coverage.exists():
                raise ValidationError("Approval and ZIP coverage are required to publish.")
            if not any(
                provider.calendar_days.filter(key__in=list("0123456")).values_list(
                    "windows", flat=True
                )
            ):
                raise ValidationError("Set weekly hours before publishing.")
        form.save()
        return Response(form.data)
