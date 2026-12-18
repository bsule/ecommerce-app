import math
from datetime import timedelta

from django.db.models import Avg, Count, F, Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .availability import slots
from .models import Booking, Coverage, DiscoveryMetrics, Listing, ServiceReview

PAGE_SIZE = 12
EARLIEST_LOOKAHEAD_DAYS = 14


def visible_reviews():
    return ServiceReview.objects.filter(
        booking__status=Booking.Status.COMPLETED, hidden=False, removed=False
    )


def provider_ratings(provider_ids):
    rows = (
        visible_reviews()
        .filter(booking__provider_id__in=provider_ids)
        .values("booking__provider_id")
        .annotate(count=Count("pk"), average=Avg("rating"))
    )
    return {row["booking__provider_id"]: row for row in rows}


def earliest_start(listing):
    today = timezone.now().date()
    for offset in range(0, EARLIEST_LOOKAHEAD_DAYS, 7):
        first = today + timedelta(days=offset)
        found = slots(listing, first, first + timedelta(days=6))
        if found:
            return found[0]
    return None


class ServiceListingSerializer(serializers.ModelSerializer):
    """Public listing fields. Instructions, contact details and schedules stay private."""

    provider = serializers.CharField(source="provider.name")
    provider_slug = serializers.CharField(source="provider.slug")
    neighborhood = serializers.CharField(source="provider.neighborhood")
    timezone = serializers.CharField(source="provider.timezone")
    rating_average = serializers.SerializerMethodField()
    rating_count = serializers.SerializerMethodField()
    earliest_start = serializers.SerializerMethodField()

    def _rating(self, listing):
        ratings = self.context.get("ratings")
        if ratings is None:
            ratings = provider_ratings([listing.provider_id])
        return ratings.get(listing.provider_id) or {"count": 0, "average": None}

    def get_rating_average(self, listing) -> float | None:
        average = self._rating(listing)["average"]
        return round(average, 2) if average is not None else None

    def get_rating_count(self, listing) -> int:
        return self._rating(listing)["count"]

    def get_earliest_start(self, listing) -> str | None:
        earliest = self.context.get("earliest", {})
        if listing.pk in earliest:
            value = earliest[listing.pk]
        else:
            value = earliest_start(listing)
        return value.isoformat().replace("+00:00", "Z") if value else None

    class Meta:
        model = Listing
        fields = (
            "slug",
            "title",
            "category",
            "description",
            "scope",
            "exclusions",
            "price_cents",
            "duration_minutes",
            "cancellation_hours",
            "offers_in_home",
            "provider",
            "provider_slug",
            "neighborhood",
            "timezone",
            "rating_average",
            "rating_count",
            "earliest_start",
        )


class DiscoveryQuery(serializers.Serializer):
    zip = serializers.RegexField(r"^[0-9]{5}$", required=False)
    q = serializers.CharField(max_length=100, required=False, allow_blank=True)
    category = serializers.CharField(max_length=60, required=False, allow_blank=True)
    date = serializers.DateField(required=False)
    max_price = serializers.IntegerField(
        min_value=0, required=False, help_text="Highest price in cents."
    )
    mode = serializers.ChoiceField(
        choices=("drop_off", "in_home"),
        required=False,
        help_text="drop_off lists bookable workshops; in_home lists providers that quote "
        "for in-home work.",
    )
    page = serializers.IntegerField(min_value=1, default=1)

    def validate_date(self, value):
        today = timezone.now().date()
        if not today - timedelta(days=1) <= value <= today + timedelta(days=60):
            raise serializers.ValidationError("Choose a date within the next 60 days.")
        return value


class DiscoveryPage(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=("ok", "no_coverage", "no_match", "no_availability"),
        help_text="Why the results are empty, so the UI can suggest the right next step.",
    )
    count = serializers.IntegerField()
    page = serializers.IntegerField()
    pages = serializers.IntegerField()
    categories = serializers.ListField(child=serializers.CharField())
    results = ServiceListingSerializer(many=True)


class PublicListingView:
    permission_classes = [AllowAny]
    serializer_class = ServiceListingSerializer
    queryset = (
        Listing.objects.filter(published=True, provider__approved=True)
        .select_related("provider")
        .order_by("price_cents", "slug")
    )


class ServiceList(PublicListingView, generics.GenericAPIView):
    throttle_scope = "service_search"

    @extend_schema(
        operation_id="services_list", parameters=[DiscoveryQuery], responses=DiscoveryPage
    )
    def get(self, request):
        form = DiscoveryQuery(data=request.query_params)
        form.is_valid(raise_exception=True)
        query = form.validated_data
        queryset = self.get_queryset()
        categories = sorted(set(queryset.values_list("category", flat=True)))
        if zip_code := query.get("zip"):
            covered = Coverage.objects.filter(
                zip_code=zip_code, provider__approved=True, provider__listings__published=True
            ).exists()
            queryset = queryset.filter(provider__coverage__zip_code=zip_code)
        else:
            covered = True
        if category := query.get("category", "").strip():
            queryset = queryset.filter(category__iexact=category)
        for term in query.get("q", "").split():
            queryset = queryset.filter(
                Q(title__icontains=term)
                | Q(category__icontains=term)
                | Q(description__icontains=term)
                | Q(provider__name__icontains=term)
            )
        if (max_price := query.get("max_price")) is not None:
            queryset = queryset.filter(price_cents__lte=max_price)
        if query.get("mode") == "in_home":
            queryset = queryset.filter(offers_in_home=True)
        listings = list(queryset.distinct())
        matched = bool(listings)
        earliest = {}
        if day := query.get("date"):
            available = []
            for listing in listings:
                if found := slots(listing, day, day):
                    earliest[listing.pk] = found[0]
                    available.append(listing)
            listings = available
            metric, _ = DiscoveryMetrics.objects.get_or_create(day=timezone.now().date())
            DiscoveryMetrics.objects.filter(pk=metric.pk).update(
                searches=F("searches") + 1,
                available_searches=F("available_searches") + int(bool(listings)),
            )
        pages = max(1, math.ceil(len(listings) / PAGE_SIZE))
        page = min(query["page"], pages)
        shown = listings[(page - 1) * PAGE_SIZE : page * PAGE_SIZE]
        if not day:
            earliest = {listing.pk: earliest_start(listing) for listing in shown}
        if listings:
            status = "ok"
        elif not covered:
            status = "no_coverage"
        elif not matched:
            status = "no_match"
        else:
            status = "no_availability"
        context = {
            "ratings": provider_ratings({listing.provider_id for listing in shown}),
            "earliest": earliest,
        }
        return Response(
            {
                "status": status,
                "count": len(listings),
                "page": page,
                "pages": pages,
                "categories": categories,
                "results": ServiceListingSerializer(shown, many=True, context=context).data,
            }
        )


class ServiceDetail(PublicListingView, generics.RetrieveAPIView):
    lookup_field = "slug"
