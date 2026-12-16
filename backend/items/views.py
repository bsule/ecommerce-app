from datetime import timedelta

from django.conf import settings
from django.db.models import Case, Count, F, FloatField, Max, Min, Q, Value, When
from django.db.models.functions import Cast, Round
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core.exceptions import StoreError

from .models import Brand, Category, items
from .permissions import IsAdminOrReadOnly
from .search import search_catalog
from .serializers import (
    BrandCountSerializer,
    CategoryDetailSerializer,
    CategoryNodeSerializer,
    FacetsSerializer,
    ItemDetailSerializer,
    ItemFilters,
    ItemSummarySerializer,
    ItemWriteSerializer,
    media_url,
)

ORDER = {
    "featured": ("-is_featured", "-sales_count", "name"),
    "relevance": ("-is_featured", "-sales_count", "name"),
    "price_asc": ("price",),
    "price_desc": ("-price",),
    "rating": ("-review_avg", "-total_reviews"),
    "newest": ("-created_at",),
    "best_selling": ("-sales_count",),
    "discount": ("-discount", "price"),
}


def catalog():
    return items.objects.active().exclude(slug__isnull=True).select_related("brand", "category")


def descendants(slug):
    categories = list(Category.objects.values_list("id", "slug", "parent_id"))
    selected = {pk for pk, category_slug, _ in categories if slug == category_slug}
    pending = selected.copy()
    while pending:
        pending = {pk for pk, _, parent in categories if parent in pending and pk not in selected}
        selected.update(pending)
    return selected


def filter_catalog(params):
    queryset = catalog()
    if query := params.get("q"):
        queryset = search_catalog(queryset, query)
    if category := params.get("category"):
        queryset = queryset.filter(category_id__in=descendants(category))
    if brand := params.get("brand"):
        queryset = queryset.filter(brand__slug__in=brand.split(","))
    for param, lookup in (
        ("min_price", "price__gte"),
        ("max_price", "price__lte"),
        ("min_rating", "review_avg__gte"),
    ):
        if param in params:
            queryset = queryset.filter(**{lookup: params[param]})
    if params.get("in_stock"):
        queryset = queryset.filter(amount_in_stock__gt=0)
    if params.get("on_sale"):
        queryset = queryset.filter(compare_at_price__gt=F("price"))
    if params.get("new"):
        queryset = queryset.filter(
            created_at__gte=timezone.now() - timedelta(days=settings.NEW_ARRIVAL_DAYS)
        )
    if params.get("featured"):
        queryset = queryset.filter(is_featured=True)
    if excluded := params.get("exclude"):
        queryset = queryset.exclude(pk__in=excluded.split(","))
    if raw_ids := params.get("ids"):
        ids = list(dict.fromkeys(map(int, raw_ids.split(","))))
        order = Case(*[When(pk=pk, then=Value(index)) for index, pk in enumerate(ids)])
        return queryset.filter(pk__in=ids).order_by(order, "pk")
    sort = params.get("sort", "relevance" if query else "featured")
    if sort == "relevance" and query and "relevance" in queryset.query.annotations:
        return queryset.order_by("-relevance", "-sales_count", "pk")
    if sort == "discount":
        original = Cast("compare_at_price", FloatField())
        queryset = queryset.annotate(
            discount=Case(
                When(
                    compare_at_price__gt=F("price"),
                    then=Round((original - Cast("price", FloatField())) * 100 / original),
                ),
                default=Value(0.0),
                output_field=FloatField(),
            )
        )
    return queryset.order_by(*ORDER[sort], "pk")


class ItemNotFound(StoreError):
    status_code = 404
    default_code = "item_not_found"
    default_detail = "The requested product does not exist."


class ItemListView(generics.ListCreateAPIView):
    permission_classes = [IsAdminOrReadOnly]
    serializer_class = ItemSummarySerializer
    queryset = items.objects.none()

    @extend_schema(parameters=[ItemFilters])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    @extend_schema(request=ItemWriteSerializer, responses={201: ItemDetailSerializer})
    def post(self, request, *args, **kwargs):
        serializer = ItemWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            ItemDetailSerializer(serializer.save()).data, status=status.HTTP_201_CREATED
        )

    def get_queryset(self):
        filters = ItemFilters(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        return filter_catalog(filters.validated_data)


class ItemDetailView(generics.RetrieveAPIView):
    serializer_class = ItemDetailSerializer
    queryset = catalog().prefetch_related("images")
    lookup_field = "slug"
    permission_classes = [IsAdminOrReadOnly]

    def get_object(self):
        try:
            return self.get_queryset().get(slug=self.kwargs["slug"])
        except items.DoesNotExist as exc:
            raise ItemNotFound() from exc

    @extend_schema(request=ItemWriteSerializer, responses=ItemDetailSerializer)
    def patch(self, request, *args, **kwargs):
        item = get_object_or_404(items.objects.all(), slug=self.kwargs["slug"])
        serializer = ItemWriteSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return Response(ItemDetailSerializer(serializer.save()).data)

    @extend_schema(responses={204: None})
    def delete(self, request, *args, **kwargs):
        item = get_object_or_404(items.objects.all(), slug=self.kwargs["slug"])
        item.is_active = False
        item.save(update_fields=["is_active", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class RelatedItemsView(ItemDetailView):
    http_method_names = ["get", "head", "options"]
    pagination_class = None
    filter_backends = []

    @extend_schema(responses=ItemSummarySerializer(many=True))
    def get(self, request, *args, **kwargs):
        item = self.get_object()
        query = (
            catalog()
            .exclude(pk=item.pk)
            .filter(Q(category=item.category) | Q(brand_id=item.brand_id) | Q(is_featured=True))
        )
        priority = Case(
            When(category=item.category, then=Value(0)),
            When(brand_id=item.brand_id, then=Value(1)),
            default=Value(2),
        )
        related = query.order_by(priority, "-sales_count", "pk")[:8]
        return Response(ItemSummarySerializer(related, many=True).data)


def category_counts(queryset, categories=None):
    direct_counts = dict(queryset.order_by().values_list("category_id").annotate(count=Count("pk")))
    parents = (
        dict(Category.objects.values_list("pk", "parent_id"))
        if categories is None
        else {category.pk: category.parent_id for category in categories}
    )
    counts = {}
    for category, count in direct_counts.items():
        current = category
        visited = set()
        while current is not None and current not in visited:
            counts[current] = counts.get(current, 0) + count
            visited.add(current)
            current = parents.get(current)
    return counts


class FacetsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(parameters=[ItemFilters], responses=FacetsSerializer)
    def get(self, request):
        filters = ItemFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data

        def without(*fields):
            return filter_catalog(
                {key: value for key, value in params.items() if key not in fields}
            )

        category_totals = category_counts(without("category"))
        brand_totals = dict(
            without("brand").order_by().values_list("brand_id").annotate(count=Count("pk"))
        )
        selected_brands = set(params.get("brand", "").split(","))
        price = without("min_price", "max_price").aggregate(min=Min("price"), max=Max("price"))
        payload = {
            "total": without().count(),
            "categories": [
                {
                    "slug": category.slug,
                    "name": category.name,
                    "count": category_totals.get(category.pk, 0),
                }
                for category in Category.objects.exclude(slug__isnull=True)
                if category_totals.get(category.pk) or category.slug == params.get("category")
            ],
            "brands": [
                {"slug": brand.slug, "name": brand.name, "count": brand_totals.get(brand.pk, 0)}
                for brand in Brand.objects.order_by("name")
                if brand_totals.get(brand.pk) or brand.slug in selected_brands
            ],
            "price": price,
            "ratings": [
                {
                    "min_rating": threshold,
                    "count": without("min_rating").filter(review_avg__gte=threshold).count(),
                }
                for threshold in range(4, 0, -1)
            ],
            "in_stock": without("in_stock").filter(amount_in_stock__gt=0).count(),
            "on_sale": without("on_sale").filter(compare_at_price__gt=F("price")).count(),
            "new": without("new")
            .filter(created_at__gte=timezone.now() - timedelta(days=settings.NEW_ARRIVAL_DAYS))
            .count(),
        }
        return Response(FacetsSerializer(payload).data)


def category_tree():
    categories = list(Category.objects.exclude(slug__isnull=True))
    counts = category_counts(catalog(), categories)
    nodes = {}
    for category in categories:
        nodes[category.pk] = {
            "slug": category.slug,
            "name": category.name,
            "description": category.description,
            "image": media_url(category.image),
            "item_count": counts.get(category.pk, 0),
            "children": [],
            "parent": category.parent_id,
        }
    roots = []
    for node in nodes.values():
        parent = nodes.get(node["parent"])
        if parent is None:
            roots.append(node)
        else:
            parent["children"].append(node)
    return roots, nodes


class CategoriesView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=CategoryNodeSerializer(many=True))
    def get(self, request):
        roots, _ = category_tree()
        return Response(CategoryNodeSerializer(roots, many=True).data)


class CategoryDetailView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=CategoryDetailSerializer)
    def get(self, request, slug):
        category = get_object_or_404(Category, slug=slug)
        _, nodes = category_tree()
        data = {**nodes[category.pk], "breadcrumbs": category.breadcrumbs()}
        return Response(CategoryDetailSerializer(data).data)


class BrandsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=BrandCountSerializer(many=True))
    def get(self, request):
        brands = (
            Brand.objects.annotate(
                item_count=Count(
                    "items", filter=Q(items__is_active=True, items__slug__isnull=False)
                )
            )
            .filter(item_count__gt=0)
            .order_by("name")
        )
        return Response(BrandCountSerializer(brands, many=True).data)
