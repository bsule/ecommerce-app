from datetime import timedelta

from django.db.models import F, Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers
from rest_framework.permissions import AllowAny

from .availability import slots
from .models import DiscoveryMetrics, Listing


class ServiceListingSerializer(serializers.ModelSerializer):
    provider = serializers.CharField(source="provider.name")
    neighborhood = serializers.CharField(source="provider.neighborhood")
    timezone = serializers.CharField(source="provider.timezone")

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
            "provider",
            "neighborhood",
            "timezone",
        )


class DiscoveryQuery(serializers.Serializer):
    zip = serializers.RegexField(r"^[0-9]{5}$", required=False)
    q = serializers.CharField(max_length=100, required=False, allow_blank=True)
    date = serializers.DateField(required=False)

    def validate_date(self, value):
        today = timezone.now().date()
        if not today - timedelta(days=1) <= value <= today + timedelta(days=60):
            raise serializers.ValidationError("Choose a date within the next 60 days.")
        return value


class PublicListingView:
    permission_classes = [AllowAny]
    serializer_class = ServiceListingSerializer
    queryset = (
        Listing.objects.filter(published=True, provider__approved=True)
        .select_related("provider")
        .order_by("price_cents", "slug")
    )


@extend_schema(parameters=[DiscoveryQuery])
class ServiceList(PublicListingView, generics.ListAPIView):
    pagination_class = None
    throttle_scope = "service_search"

    def get_queryset(self):
        form = DiscoveryQuery(data=self.request.query_params)
        form.is_valid(raise_exception=True)
        queryset = super().get_queryset()
        if zip_code := form.validated_data.get("zip"):
            queryset = queryset.filter(provider__coverage__zip_code=zip_code)
        if query := form.validated_data.get("q"):
            for term in query.split():
                queryset = queryset.filter(
                    Q(title__icontains=term)
                    | Q(category__icontains=term)
                    | Q(description__icontains=term)
                )
        if day := form.validated_data.get("date"):
            matches = [listing for listing in queryset if slots(listing, day, day)]
            metric, _ = DiscoveryMetrics.objects.get_or_create(day=timezone.now().date())
            DiscoveryMetrics.objects.filter(pk=metric.pk).update(
                searches=F("searches") + 1,
                available_searches=F("available_searches") + int(bool(matches)),
            )
            return matches
        return queryset


class ServiceDetail(PublicListingView, generics.RetrieveAPIView):
    lookup_field = "slug"
