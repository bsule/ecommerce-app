from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import Booking, ServiceReview, ServiceReviewReport
from .views import PublicListingView


class ReviewDetails(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    rating = serializers.IntegerField(min_value=1, max_value=5)

    class Meta:
        model = ServiceReview
        fields = ("id", "rating", "comment")


class VerifyReviewView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=ReviewDetails, responses=ReviewDetails)
    @transaction.atomic
    def put(self, request, pk):
        booking = get_object_or_404(
            Booking.objects.select_for_update(), pk=pk, customer=request.user
        )
        if booking.status != Booking.Status.COMPLETED:
            raise Conflict("Only completed appointments can be reviewed.")
        if booking.provider.memberships.filter(user=request.user).exists():
            raise Conflict("You cannot review your own workshop.")
        form = ReviewDetails(data=request.data)
        form.is_valid(raise_exception=True)
        review, _ = ServiceReview.objects.update_or_create(
            booking=booking,
            defaults={**form.validated_data, "removed": False},
        )
        return Response(ReviewDetails(review).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        booking = get_object_or_404(Booking, pk=pk, customer=request.user)
        ServiceReview.objects.filter(booking=booking).update(removed=True)
        return Response(status=204)


class PublicReview(serializers.ModelSerializer):
    """A verified review. Booking identifiers, notes and contact details never appear here."""

    service = serializers.CharField(source="booking.title")
    this_service = serializers.SerializerMethodField()
    verified = serializers.SerializerMethodField()

    def get_this_service(self, review) -> bool:
        return review.booking.listing_id == self.context["listing"].pk

    def get_verified(self, review) -> bool:
        return True

    class Meta:
        model = ServiceReview
        fields = ("rating", "comment", "service", "this_service", "verified", "created_at")


class PublicReviews(serializers.Serializer):
    count = serializers.IntegerField(help_text="Verified reviews for the whole workshop.")
    average = serializers.FloatField(allow_null=True)
    service_count = serializers.IntegerField(help_text="Verified reviews for this service only.")
    service_average = serializers.FloatField(allow_null=True)
    reviews = PublicReview(many=True)


class PublicReviewsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=PublicReviews)
    def get(self, request, slug):
        from django.db.models import Avg, Count

        listing = get_object_or_404(PublicListingView.queryset, slug=slug)
        reviews = ServiceReview.objects.filter(
            booking__provider=listing.provider,
            booking__status=Booking.Status.COMPLETED,
            hidden=False,
            removed=False,
        )
        stats = reviews.aggregate(count=Count("pk"), average=Avg("rating"))
        service = reviews.filter(booking__listing=listing).aggregate(
            service_count=Count("pk"), service_average=Avg("rating")
        )
        recent = reviews.select_related("booking").order_by("-created_at", "-pk")[:12]
        return Response(
            PublicReviews(
                {**stats, **service, "reviews": recent}, context={"listing": listing}
            ).data
        )


class ReviewReportWrite(serializers.Serializer):
    reason = serializers.CharField(max_length=400)


class ReportReviewView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=ReviewReportWrite, responses={204: None})
    def post(self, request, pk):
        review = get_object_or_404(
            ServiceReview.objects.filter(
                booking__status=Booking.Status.COMPLETED,
                removed=False,
                hidden=False,
                booking__provider__memberships__user=request.user,
            ),
            pk=pk,
        )
        form = ReviewReportWrite(data=request.data)
        form.is_valid(raise_exception=True)
        ServiceReviewReport.objects.get_or_create(
            review=review,
            reporter=request.user,
            defaults={"reason": form.validated_data["reason"]},
        )
        return Response(status=204)
