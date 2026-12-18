from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .availability import slots
from .booking_views import SlotRange, provider_for, publish_problems
from .models import Coverage, ProviderMembership
from .views import ServiceListingSerializer


class CoverageWrite(serializers.Serializer):
    zip_codes = serializers.ListField(
        child=serializers.RegexField(r"^[0-9]{5}$"), max_length=200, allow_empty=True
    )


class CoverageView(APIView):
    """ZIP codes a provider serves. Removing one never changes existing appointments."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=CoverageWrite)
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        zips = provider.coverage.order_by("zip_code").values_list("zip_code", flat=True)
        return Response({"zip_codes": list(zips)})

    @extend_schema(request=CoverageWrite, responses=CoverageWrite)
    @transaction.atomic
    def put(self, request, slug):
        provider = provider_for(
            request.user, slug, lock=True, roles=ProviderMembership.LISTING_ROLES
        )
        form = CoverageWrite(data=request.data)
        form.is_valid(raise_exception=True)
        wanted = sorted(set(form.validated_data["zip_codes"]))
        provider.coverage.exclude(zip_code__in=wanted).delete()
        Coverage.objects.bulk_create(
            [Coverage(provider=provider, zip_code=zip_code) for zip_code in wanted],
            ignore_conflicts=True,
        )
        return Response({"zip_codes": wanted})


class ListingPreview(serializers.Serializer):
    listing = ServiceListingSerializer()
    timezone = serializers.CharField()
    starts = serializers.ListField(child=serializers.DateTimeField())
    problems = serializers.ListField(
        child=serializers.CharField(), help_text="What must be fixed before publishing."
    )


class ListingPreviewView(APIView):
    """The customer view of a listing, including drafts, with the times customers would see."""

    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[SlotRange], responses=ListingPreview)
    def get(self, request, slug, listing_slug):
        provider = provider_for(request.user, slug)
        listing = get_object_or_404(provider.listings.select_related("provider"), slug=listing_slug)
        form = SlotRange(data=request.query_params)
        form.is_valid(raise_exception=True)
        return Response(
            ListingPreview(
                {
                    "listing": listing,
                    "timezone": provider.timezone,
                    "starts": slots(listing, **form.validated_data),
                    "problems": publish_problems(
                        provider, {"scope": listing.scope, "exclusions": listing.exclusions}
                    ),
                }
            ).data
        )
