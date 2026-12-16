from datetime import timedelta
from uuid import uuid4

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .availability import occupied_interval
from .booking_views import Conflict, validate_slot
from .models import Booking, Listing, Provider, ServiceJob, ServiceOffer
from .notifications import record_event


class JobDetails(serializers.ModelSerializer):
    zip_code = serializers.RegexField(r"^[0-9]{5}$")
    id = serializers.IntegerField(read_only=True)

    class Meta:
        model = ServiceJob
        fields = ("id", "zip_code", "category", "scope", "expires_at", "closed", "booking")
        read_only_fields = ("expires_at", "closed", "booking")


class OfferDetails(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    revision = serializers.IntegerField(read_only=True)
    provider_name = serializers.CharField(source="listing.provider.name", read_only=True)
    price_cents = serializers.IntegerField(min_value=1, max_value=10000000)

    class Meta:
        model = ServiceOffer
        fields = (
            "id",
            "listing",
            "provider_name",
            "price_cents",
            "scope",
            "start",
            "expires_at",
            "withdrawn",
            "revision",
        )
        read_only_fields = ("expires_at",)


def eligible(user, job):
    return Listing.objects.filter(
        published=True,
        provider__approved=True,
        provider__memberships__user=user,
        provider__coverage__zip_code=job.zip_code,
        category__iexact=job.category,
    )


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
            published=True, provider__approved=True, provider__memberships__user=request.user
        )
        from django.db.models import Exists, OuterRef

        matches = listings.filter(
            provider__coverage__zip_code=OuterRef("zip_code"), category__iexact=OuterRef("category")
        )
        jobs = (
            ServiceJob.objects.filter(
                Exists(matches),
                closed=False,
                expires_at__gt=timezone.now(),
            )
            .exclude(customer=request.user)
            .order_by("-pk")[:100]
        )
        return Response(MatchingJob(jobs, many=True, context={"user": request.user}).data)


class JobOffersView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=OfferDetails(many=True))
    def get(self, request, pk):
        job = get_object_or_404(ServiceJob, pk=pk)
        offers = job.offers.select_related("listing__provider").order_by("price_cents", "pk")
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
        if job.closed or offer.withdrawn or min(job.expires_at, offer.expires_at) <= timezone.now():
            raise Conflict("This offer is no longer open.")
        if offer.revision != form.validated_data["revision"]:
            raise Conflict("This offer changed. Review the latest quote.")
        listing = offer.listing
        listing.provider = Provider.objects.select_for_update().get(pk=listing.provider_id)
        listing.refresh_from_db()
        if (
            not listing.provider.coverage.filter(zip_code=job.zip_code).exists()
            or listing.category.casefold() != job.category.casefold()
        ):
            raise Conflict("The provider no longer covers this job.")
        validate_slot(listing, offer.start)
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
            title=listing.title,
            scope=offer.scope,
            price_cents=offer.price_cents,
            duration_minutes=listing.duration_minutes,
            buffer_before=listing.buffer_before,
            buffer_after=listing.buffer_after,
            request_key=uuid4(),
        )
        job.closed = True
        job.save(update_fields=["closed", "booking"])
        record_event(booking=job.booking, action="accept", actor=request.user)
        return Response(JobDetails(job).data)
