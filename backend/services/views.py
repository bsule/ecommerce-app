from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers
from rest_framework.permissions import AllowAny

from .models import Listing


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
        return queryset


class ServiceDetail(PublicListingView, generics.RetrieveAPIView):
    lookup_field = "slug"
