from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import Booking, BookingIssue, ListingReport
from .views import PublicListingView


class ListingReportWrite(serializers.Serializer):
    reason = serializers.CharField(max_length=400)


class ReportListingView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "service_write"

    @extend_schema(request=ListingReportWrite, responses={201: None})
    def post(self, request, slug):
        listing = get_object_or_404(PublicListingView.queryset, slug=slug)
        form = ListingReportWrite(data=request.data)
        form.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                ListingReport.objects.create(
                    listing=listing, reporter=request.user, reason=form.validated_data["reason"]
                )
        except IntegrityError as error:
            raise Conflict("You already reported this listing. Staff will review it.") from error
        return Response(status=201)


class IssueWrite(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)

    class Meta:
        model = BookingIssue
        fields = ("id", "kind", "description", "created_at", "resolved_at", "resolution")
        read_only_fields = ("created_at", "resolved_at", "resolution")


class BookingIssuesView(APIView):
    """Either party can ask staff for help with an appointment."""

    permission_classes = [IsAuthenticated]
    throttle_scope = "service_write"

    def booking(self, request, pk):
        visible = Booking.objects.filter(customer=request.user) | Booking.objects.filter(
            provider__memberships__user=request.user
        )
        return get_object_or_404(visible.distinct(), pk=pk)

    @extend_schema(responses=IssueWrite(many=True))
    def get(self, request, pk):
        booking = self.booking(request, pk)
        issues = booking.issues.filter(reporter=request.user).order_by("-pk")
        return Response(IssueWrite(issues, many=True).data)

    @extend_schema(request=IssueWrite, responses={201: IssueWrite})
    def post(self, request, pk):
        booking = self.booking(request, pk)
        form = IssueWrite(data=request.data)
        form.is_valid(raise_exception=True)
        if booking.issues.filter(reporter=request.user, resolved_at__isnull=True).exists():
            raise Conflict("Staff are already looking at your open report for this appointment.")
        issue = form.save(booking=booking, reporter=request.user)
        return Response(IssueWrite(issue).data, status=201)
