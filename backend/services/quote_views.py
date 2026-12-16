from datetime import timedelta
from uuid import uuid4

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .availability import occupied_interval
from .booking_views import Conflict, snapshot_terms, validate_slot
from .models import Booking, Listing, Provider, ProviderMembership, ServiceJob, ServiceOffer
from .notifications import record_event


class JobDetails(serializers.ModelSerializer):
    service_address = serializers.CharField(
        write_only=True, required=False, allow_blank=True, max_length=240
    )
    in_home = serializers.SerializerMethodField()

    def get_in_home(self, job) -> bool:
        return bool(job.service_address)

    zip_code = serializers.RegexField(r"^[0-9]{5}$")
    id = serializers.IntegerField(read_only=True)
    status = serializers.SerializerMethodField()

    @extend_schema_field(serializers.ChoiceField(choices=("open", "booked", "closed", "expired")))
    def get_status(self, job):
        if job.booking_id:
            return "booked"
        if job.closed:
            return "closed"
        return "expired" if job.expires_at <= timezone.now() else "open"

    def validate(self, attrs):
        listings = Listing.objects.filter(
            published=True,
            provider__approved=True,
            provider__coverage__zip_code=attrs["zip_code"],
            category__iexact=attrs["category"],
        )
        if attrs.get("service_address"):
            listings = listings.filter(offers_in_home=True)
        if not listings.exists():
            raise ValidationError(
                {
                    "zip_code": "No providers offer this service in that ZIP code yet. "
                    "Try a nearby ZIP code or another category."
                }
            )
        return attrs

    class Meta:
        model = ServiceJob
        fields = (
            "id",
            "zip_code",
            "category",
            "scope",
            "expires_at",
            "closed",
            "booking",
            "service_address",
            "in_home",
            "status",
        )
        read_only_fields = ("expires_at", "closed", "booking")


class OfferDetails(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    revision = serializers.IntegerField(read_only=True)
    provider_name = serializers.CharField(source="listing.provider.name", read_only=True)
    timezone = serializers.CharField(source="listing.provider.timezone", read_only=True)
    price_cents = serializers.IntegerField(min_value=1, max_value=10000000)
    status = serializers.SerializerMethodField()

    @extend_schema_field(
        serializers.ChoiceField(choices=("open", "withdrawn", "expired", "accepted", "closed"))
    )
    def get_status(self, offer):
        job = offer.job
        if job.accepted_offer_id == offer.pk:
            return "accepted"
        if offer.withdrawn:
            return "withdrawn"
        if job.closed:
            return "closed"
        return "expired" if min(offer.expires_at, job.expires_at) <= timezone.now() else "open"

    class Meta:
        model = ServiceOffer
        fields = (
            "id",
            "listing",
            "provider_name",
            "timezone",
            "price_cents",
            "scope",
            "start",
            "expires_at",
            "withdrawn",
            "revision",
            "status",
        )
        read_only_fields = ("expires_at",)


def eligible(user, job):
    listings = Listing.objects.filter(
        published=True,
        provider__approved=True,
        provider__memberships__user=user,
        provider__memberships__role__in=("owner", "manager"),
        provider__coverage__zip_code=job.zip_code,
        category__iexact=job.category,
    )

    return listings.filter(offers_in_home=True) if job.service_address else listings


class JobsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=JobDetails(many=True))
    def get(self, request):
        return Response(
            JobDetails(
                ServiceJob.objects.filter(customer=request.user).order_by("-pk"), many=True
            ).data
        )

    @extend_schema(request=JobDetails, responses={201: JobDetails})
    def post(self, request):
        form = JobDetails(data=request.data)
        form.is_valid(raise_exception=True)
        form.save(customer=request.user, expires_at=timezone.now() + timedelta(days=7))
        return Response(form.data, status=201)


class OfferableListing(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()


class MatchingJob(JobDetails):
    listings = serializers.SerializerMethodField()

    @extend_schema_field(OfferableListing(many=True))
    def get_listings(self, job):
        return list(eligible(self.context["user"], job).values("id", "title"))

    class Meta(JobDetails.Meta):
        fields = (*JobDetails.Meta.fields, "listings")


class MatchingJobsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=MatchingJob(many=True))
    def get(self, request):
        listings = Listing.objects.filter(
            published=True,
            provider__approved=True,
            provider__memberships__user=request.user,
            provider__memberships__role__in=("owner", "manager"),
        )

        matches = listings.filter(
            provider__coverage__zip_code=OuterRef("zip_code"), category__iexact=OuterRef("category")
        )
        jobs = (
            ServiceJob.objects.filter(
                (Q(service_address="") & Exists(matches))
                | (~Q(service_address="") & Exists(matches.filter(offers_in_home=True))),
                closed=False,
                expires_at__gt=timezone.now(),
            )
            .exclude(customer=request.user)
            .order_by("-pk")[:100]
        )
        return Response(MatchingJob(jobs, many=True, context={"user": request.user}).data)


def add_travel_buffers(listing, job):
    """In-home visits reserve the listing's travel time on both sides."""
    if job.service_address:
        listing.buffer_before = max(listing.travel_minutes, listing.buffer_before)
        listing.buffer_after = max(listing.travel_minutes, listing.buffer_after)


class JobOffersView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=OfferDetails(many=True))
    def get(self, request, pk):
        job = get_object_or_404(ServiceJob, pk=pk)
        offers = job.offers.select_related("listing__provider", "job").order_by("price_cents", "pk")
        if job.customer_id != request.user.pk:
            offers = offers.filter(listing__in=eligible(request.user, job))
        return Response(OfferDetails(offers, many=True).data)

    @extend_schema(request=OfferDetails, responses=OfferDetails)
    @transaction.atomic
    def put(self, request, pk):
        job = get_object_or_404(ServiceJob.objects.select_for_update(), pk=pk)
        if job.customer_id == request.user.pk:
            raise ValidationError("You cannot quote your own job.")
        if job.closed or job.expires_at <= timezone.now():
            raise Conflict("This job is closed.")
        form = OfferDetails(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        listing = get_object_or_404(eligible(request.user, job), pk=data["listing"].pk)
        listing.provider = Provider.objects.select_for_update().get(pk=listing.provider_id)
        listing.refresh_from_db()
        add_travel_buffers(listing, job)
        existing = job.offers.filter(listing=listing).first()
        if not data.get("withdrawn", False):
            validate_slot(listing, data["start"])
        elif not existing:
            raise ValidationError("There is no offer to withdraw.")
        offer, _ = ServiceOffer.objects.update_or_create(
            job=job,
            listing=listing,
            defaults={
                "price_cents": data["price_cents"],
                "scope": data["scope"],
                "start": data["start"],
                "expires_at": min(
                    job.expires_at, data["start"], timezone.now() + timedelta(days=2)
                ),
                "withdrawn": data.get("withdrawn", False),
                "revision": existing.revision + 1 if existing else 1,
            },
        )
        return Response(OfferDetails(offer).data)


class OfferAcceptance(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)


class AcceptOfferView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=OfferAcceptance, responses=JobDetails)
    @transaction.atomic
    def post(self, request, pk, offer_id):
        job = get_object_or_404(
            ServiceJob.objects.select_for_update(), pk=pk, customer=request.user
        )
        form = OfferAcceptance(data=request.data)
        form.is_valid(raise_exception=True)
        offer = get_object_or_404(job.offers.select_related("listing"), pk=offer_id)
        if job.accepted_offer_id == offer.pk and offer.revision == form.validated_data["revision"]:
            return Response(JobDetails(job).data)
        now = timezone.now()
        still_open = [
            other.pk
            for other in job.offers.filter(withdrawn=False, expires_at__gt=now).exclude(pk=offer.pk)
        ]
        if job.closed or offer.withdrawn or min(job.expires_at, offer.expires_at) <= now:
            raise Conflict(
                "This offer is no longer open."
                + (
                    f" {len(still_open)} other offer(s) are still open."
                    if still_open and not job.closed
                    else ""
                ),
                details={"open_offers": [] if job.closed else still_open},
            )
        if offer.revision != form.validated_data["revision"]:
            raise Conflict(
                "The provider changed this offer after you opened it. Review the latest "
                "version before accepting.",
                "stale_version",
                {"open_offers": [offer.pk, *still_open]},
            )
        listing = offer.listing
        listing.provider = Provider.objects.select_for_update().get(pk=listing.provider_id)
        listing.refresh_from_db()
        if (
            not listing.provider.coverage.filter(zip_code=job.zip_code).exists()
            or listing.category.casefold() != job.category.casefold()
        ):
            raise Conflict("The provider no longer covers this job.")
        if job.service_address and not listing.offers_in_home:
            raise Conflict("This provider no longer offers in-home work.")
        add_travel_buffers(listing, job)
        staff_calendar_id = validate_slot(listing, offer.start)
        end, left, right = occupied_interval(
            offer.start, listing.duration_minutes, listing.buffer_before, listing.buffer_after
        )
        job.booking = Booking.objects.create(
            provider=listing.provider,
            listing=listing,
            customer=request.user,
            start=offer.start,
            requested_start=offer.start,
            end=end,
            occupied_start=left,
            occupied_end=right,
            deadline=offer.start,
            status=Booking.Status.CONFIRMED,
            staff_calendar_id=staff_calendar_id,
            service_address=job.service_address,
            request_key=uuid4(),
            **{
                **snapshot_terms(listing, in_home=bool(job.service_address)),
                "scope": offer.scope,
                "price_cents": offer.price_cents,
            },
        )
        job.closed = True
        job.accepted_offer = offer
        job.save(update_fields=["closed", "booking", "accepted_offer"])
        record_event(booking=job.booking, action="accept", actor=request.user)
        return Response(JobDetails(job).data)


class CloseJobView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses=JobDetails)
    @transaction.atomic
    def post(self, request, pk):
        job = get_object_or_404(
            ServiceJob.objects.select_for_update(), pk=pk, customer=request.user
        )
        if job.booking_id:
            raise Conflict("Manage confirmed work from your appointments.")
        if not job.closed:
            job.closed = True
            job.save(update_fields=["closed"])
        return Response(JobDetails(job).data)


class WithdrawOfferView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=OfferAcceptance, responses=OfferDetails)
    @transaction.atomic
    def post(self, request, pk, offer_id):
        job = get_object_or_404(ServiceJob.objects.select_for_update(), pk=pk)
        offer = get_object_or_404(
            job.offers.filter(
                listing__provider__memberships__user=request.user,
                listing__provider__memberships__role__in=ProviderMembership.LISTING_ROLES,
            ),
            pk=offer_id,
        )
        form = OfferAcceptance(data=request.data)
        form.is_valid(raise_exception=True)
        if job.closed or offer.revision != form.validated_data["revision"]:
            raise Conflict("This offer changed or the job is closed.")
        offer.withdrawn = True
        offer.revision += 1
        offer.save(update_fields=["withdrawn", "revision"])
        return Response(OfferDetails(offer).data)
