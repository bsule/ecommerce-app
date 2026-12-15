from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Avg, Count, Exists, OuterRef
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import exceptions, generics, serializers
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.exceptions import StoreError
from core.pagination import PageNumberPagination
from items.views import catalog
from orders.models import Order, OrderLine

from .models import Review


class AlreadyReviewed(StoreError):
    status_code = 409
    default_detail = "You have already reviewed this product."
    default_code = "already_reviewed"


class ReviewAuthorSerializer(serializers.Serializer):
    display_name = serializers.CharField()


class ReviewSerializer(serializers.ModelSerializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)
    author = serializers.SerializerMethodField()
    verified_purchase = serializers.BooleanField(read_only=True, default=False)
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = (
            "id",
            "rating",
            "title",
            "body",
            "author",
            "verified_purchase",
            "is_mine",
            "created_at",
        )

    @extend_schema_field(ReviewAuthorSerializer)
    def get_author(self, review):
        initial = f" {review.user.last_name[0]}." if review.user.last_name else ""
        return {
            "display_name": f"{review.user.first_name}{initial}"
            if review.user.first_name
            else review.user.username
        }

    def get_is_mine(self, review) -> bool:
        return self.context["request"].user.pk == review.user_id


class ReviewSummarySerializer(serializers.Serializer):
    rating_avg = serializers.DecimalField(max_digits=3, decimal_places=2)
    review_count = serializers.IntegerField()
    histogram = serializers.DictField(child=serializers.IntegerField())


class ReviewFilters(serializers.Serializer):
    sort = serializers.ChoiceField(choices=["newest", "highest", "lowest"], default="newest")


class ReviewPagination(PageNumberPagination):
    page_size = 5


def update_rating(item):
    stats = item.reviews.aggregate(average=Avg("rating"), count=Count("pk"))
    item.review_avg = Decimal(str(stats["average"] or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    item.total_reviews = stats["count"]
    item.save(update_fields=["review_avg", "total_reviews"])


class ReviewsView(generics.ListCreateAPIView):
    serializer_class = ReviewSerializer
    pagination_class = ReviewPagination
    queryset = Review.objects.none()

    def get_permissions(self):
        return [IsAuthenticated()] if self.request.method == "POST" else [AllowAny()]

    @extend_schema(parameters=[ReviewFilters])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        item = get_object_or_404(catalog(), slug=self.kwargs["slug"])
        filters = ReviewFilters(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        order = {
            "newest": ("-created_at", "-pk"),
            "highest": ("-rating", "-created_at", "-pk"),
            "lowest": ("rating", "-created_at", "-pk"),
        }[filters.validated_data["sort"]]
        purchases = OrderLine.objects.filter(
            item_id=OuterRef("item_id"),
            order__user_id=OuterRef("user_id"),
            order__status__in=[Order.Status.PAID, Order.Status.SHIPPED, Order.Status.DELIVERED],
        )
        return (
            item.reviews.select_related("user")
            .annotate(verified_purchase=Exists(purchases))
            .order_by(*order)
        )

    @transaction.atomic
    def perform_create(self, serializer):
        item = get_object_or_404(
            catalog().select_for_update(of=("self",)), slug=self.kwargs["slug"]
        )
        if item.reviews.filter(user=self.request.user).exists():
            raise AlreadyReviewed()
        review = serializer.save(item=item, user=self.request.user)
        review.verified_purchase = OrderLine.objects.filter(
            item=item,
            order__user=self.request.user,
            order__status__in=[Order.Status.PAID, Order.Status.SHIPPED, Order.Status.DELIVERED],
        ).exists()
        update_rating(item)


class ReviewSummaryView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=ReviewSummarySerializer)
    def get(self, request, slug):
        item = get_object_or_404(catalog(), slug=slug)
        counts = dict(item.reviews.values_list("rating").annotate(count=Count("pk")))
        summary = {
            "rating_avg": item.review_avg,
            "review_count": item.total_reviews,
            "histogram": {str(rating): counts.get(rating, 0) for rating in range(5, 0, -1)},
        }
        return Response(ReviewSummarySerializer(summary).data)


class DeleteReviewView(generics.DestroyAPIView):
    queryset = Review.objects.all()
    serializer_class = ReviewSerializer

    @transaction.atomic
    def perform_destroy(self, review):
        if review.user_id != self.request.user.pk and not self.request.user.is_staff:
            raise exceptions.PermissionDenied()
        item = get_object_or_404(catalog().select_for_update(of=("self",)), pk=review.item_id)
        review.delete()
        update_rating(item)
