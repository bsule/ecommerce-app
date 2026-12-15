from decimal import Decimal

from rest_framework import serializers

from items.models import items
from items.serializers import media_url

from .models import CartItem


class CartProductSerializer(serializers.ModelSerializer):
    stock = serializers.IntegerField(source="amount_in_stock")
    in_stock = serializers.BooleanField()
    image = serializers.SerializerMethodField()

    class Meta:
        model = items
        fields = ("id", "slug", "name", "image", "price", "compare_at_price", "stock", "in_stock")

    def get_image(self, item) -> str | None:
        return media_url(item.image)


class CartLineSerializer(serializers.ModelSerializer):
    quantity = serializers.IntegerField(read_only=True)
    item = CartProductSerializer()
    line_total = serializers.DecimalField(source="total_price", max_digits=18, decimal_places=2)

    class Meta:
        model = CartItem
        fields = ("item", "quantity", "line_total")


class CartSerializer(serializers.Serializer):
    token = serializers.UUIDField(allow_null=True)
    lines = CartLineSerializer(many=True)
    item_count = serializers.IntegerField()
    subtotal = serializers.DecimalField(max_digits=18, decimal_places=2)
    updated_at = serializers.DateTimeField(allow_null=True)


def serialize_cart(cart):
    lines = list(cart.items.filter(item__is_active=True).select_related("item")) if cart else []
    return CartSerializer(
        {
            "token": cart.token if cart and cart.user_id is None else None,
            "lines": lines,
            "item_count": sum(line.quantity for line in lines),
            "subtotal": sum((line.total_price() for line in lines), Decimal(0)),
            "updated_at": cart.updated_at if cart else None,
        }
    ).data


class AddLineSerializer(serializers.Serializer):
    item_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=2**31 - 1, default=1)


class SetQuantitySerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=0, max_value=2**31 - 1)


class MergeSerializer(serializers.Serializer):
    token = serializers.UUIDField()
