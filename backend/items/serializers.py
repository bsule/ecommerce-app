from urllib.parse import urljoin

from django.conf import settings
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Brand, Category, items


class CatalogReferenceSerializer(serializers.Serializer):
    slug = serializers.SlugField(allow_null=True)
    name = serializers.CharField()


def media_url(image):
    return urljoin(settings.MEDIA_PUBLIC_URL.rstrip("/") + "/", image.name) if image else None


class ItemSummarySerializer(serializers.ModelSerializer):
    brand = CatalogReferenceSerializer(read_only=True, allow_null=True)
    category = CatalogReferenceSerializer(read_only=True)
    stock = serializers.IntegerField(source="amount_in_stock", read_only=True)
    rating_avg = serializers.DecimalField(
        source="review_avg", max_digits=3, decimal_places=2, read_only=True
    )
    review_count = serializers.IntegerField(source="total_reviews", read_only=True)
    on_sale = serializers.BooleanField(read_only=True)
    discount_percent = serializers.IntegerField(read_only=True)
    is_new = serializers.BooleanField(read_only=True)
    in_stock = serializers.BooleanField(read_only=True)
    image = serializers.SerializerMethodField()

    class Meta:
        model = items
        fields = (
            "id",
            "slug",
            "name",
            "brand",
            "category",
            "short_description",
            "price",
            "compare_at_price",
            "on_sale",
            "discount_percent",
            "is_new",
            "is_featured",
            "rating_avg",
            "review_count",
            "stock",
            "in_stock",
            "image",
        )

    def get_image(self, item) -> str | None:
        return media_url(item.image)


class ProductImageSerializer(serializers.Serializer):
    url = serializers.URLField()
    alt = serializers.CharField()


class ProductSpecSerializer(serializers.Serializer):
    label = serializers.CharField()
    value = serializers.CharField()


class ItemDetailSerializer(ItemSummarySerializer):
    images = serializers.SerializerMethodField()
    specs = ProductSpecSerializer(many=True, read_only=True)
    breadcrumbs = CatalogReferenceSerializer(
        source="category.breadcrumbs", many=True, read_only=True
    )

    class Meta(ItemSummarySerializer.Meta):
        fields = (
            *ItemSummarySerializer.Meta.fields,
            "description",
            "images",
            "specs",
            "breadcrumbs",
            "created_at",
        )

    @extend_schema_field(ProductImageSerializer(many=True))
    def get_images(self, item):
        primary = [{"url": media_url(item.image), "alt": item.name}] if item.image else []
        return [
            *primary,
            *({"url": media_url(image.image), "alt": image.alt} for image in item.images.all()),
        ]


class ItemWriteSerializer(serializers.ModelSerializer):
    brand = serializers.SlugRelatedField(slug_field="slug", queryset=Brand.objects.all())
    category = serializers.SlugRelatedField(
        slug_field="slug", queryset=Category.objects.exclude(slug__isnull=True)
    )
    stock = serializers.IntegerField(source="amount_in_stock", min_value=0, required=False)
    specs = ProductSpecSerializer(many=True, required=False)

    class Meta:
        model = items
        fields = (
            "name",
            "slug",
            "brand",
            "category",
            "price",
            "compare_at_price",
            "stock",
            "description",
            "short_description",
            "is_active",
            "is_featured",
            "specs",
        )

    def validate(self, data):
        price = data.get("price", getattr(self.instance, "price", None))
        compare_at_price = data.get(
            "compare_at_price", getattr(self.instance, "compare_at_price", None)
        )
        if compare_at_price is not None and price is not None and compare_at_price <= price:
            raise serializers.ValidationError({"compare_at_price": "Must be greater than price."})
        return data


class ItemFilters(serializers.Serializer):
    q = serializers.CharField(max_length=100, required=False)
    category = serializers.SlugField(required=False)
    brand = serializers.RegexField(r"^[\w-]+(,[\w-]+)*$", required=False)
    min_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=0, required=False
    )
    max_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=0, required=False
    )
    min_rating = serializers.IntegerField(min_value=1, max_value=4, required=False)
    in_stock = serializers.BooleanField(required=False)
    on_sale = serializers.BooleanField(required=False)
    new = serializers.BooleanField(required=False)
    featured = serializers.BooleanField(required=False)
    ids = serializers.RegexField(r"^\d+(,\d+){0,7}$", required=False)
    exclude = serializers.RegexField(r"^\d+(,\d+){0,47}$", required=False)
    sort = serializers.ChoiceField(
        choices=[
            "featured",
            "relevance",
            "price_asc",
            "price_desc",
            "rating",
            "newest",
            "best_selling",
            "discount",
        ],
        required=False,
    )


class FacetCountSerializer(CatalogReferenceSerializer):
    count = serializers.IntegerField()


class RatingFacetSerializer(serializers.Serializer):
    min_rating = serializers.IntegerField()
    count = serializers.IntegerField()


class PriceRangeSerializer(serializers.Serializer):
    min = serializers.DecimalField(max_digits=10, decimal_places=2, allow_null=True)
    max = serializers.DecimalField(max_digits=10, decimal_places=2, allow_null=True)


class FacetsSerializer(serializers.Serializer):
    total = serializers.IntegerField()
    categories = FacetCountSerializer(many=True)
    brands = FacetCountSerializer(many=True)
    price = PriceRangeSerializer()
    ratings = RatingFacetSerializer(many=True)
    in_stock = serializers.IntegerField()
    on_sale = serializers.IntegerField()
    new = serializers.IntegerField()


class BrandCountSerializer(CatalogReferenceSerializer):
    item_count = serializers.IntegerField()


class CategoryNodeSerializer(BrandCountSerializer):
    description = serializers.CharField()
    image = serializers.URLField(allow_null=True)
    children = serializers.SerializerMethodField()

    @extend_schema_field({"type": "array", "items": {"$ref": "#/components/schemas/CategoryNode"}})
    def get_children(self, node):
        return CategoryNodeSerializer(node["children"], many=True).data


class CategoryDetailSerializer(CategoryNodeSerializer):
    breadcrumbs = CatalogReferenceSerializer(many=True)
