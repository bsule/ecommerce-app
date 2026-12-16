from django.utils import timezone
from rest_framework import serializers

from .models import Order, OrderLine


class AddressSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=200)
    line1 = serializers.CharField(max_length=200)
    line2 = serializers.CharField(max_length=200, allow_blank=True, default="")
    city = serializers.CharField(max_length=100)
    region = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=32)
    country = serializers.RegexField(r"^[A-Z]{2}$")


def luhn_valid(number):
    digits = [int(digit) for digit in reversed(number)]
    return (
        sum(
            digit if index % 2 == 0 else sum(divmod(digit * 2, 10))
            for index, digit in enumerate(digits)
        )
        % 10
        == 0
    )


class PaymentInputSerializer(serializers.Serializer):
    card_number = serializers.RegexField(r"^[0-9]{13,19}$")
    exp_month = serializers.IntegerField(min_value=1, max_value=12)
    exp_year = serializers.IntegerField(min_value=2000, max_value=9999)
    cvc = serializers.RegexField(r"^[0-9]{3,4}$")
    name_on_card = serializers.CharField(max_length=200)

    def validate(self, attrs):
        if not luhn_valid(attrs["card_number"]):
            raise serializers.ValidationError({"card_number": "Invalid card number."})
        today = timezone.localdate()
        if (attrs["exp_year"], attrs["exp_month"]) < (today.year, today.month):
            raise serializers.ValidationError({"exp_month": "This card is expired."})
        return attrs


class CheckoutAddressSerializer(serializers.Serializer):
    email = serializers.EmailField()
    shipping_address = AddressSerializer()


class PlaceOrderSerializer(CheckoutAddressSerializer):
    payment = PaymentInputSerializer()


class QuoteSerializer(serializers.Serializer):
    subtotal = serializers.DecimalField(max_digits=18, decimal_places=2)
    shipping = serializers.DecimalField(max_digits=18, decimal_places=2)
    tax = serializers.DecimalField(max_digits=18, decimal_places=2)
    total = serializers.DecimalField(max_digits=18, decimal_places=2)
    free_shipping_threshold = serializers.DecimalField(max_digits=18, decimal_places=2)
    item_count = serializers.IntegerField()


class OrderLineSerializer(serializers.ModelSerializer):
    item_id = serializers.IntegerField(allow_null=True)

    class Meta:
        model = OrderLine
        fields = ("item_id", "slug", "name", "image", "unit_price", "quantity", "line_total")


class PaymentSummarySerializer(serializers.Serializer):
    brand = serializers.CharField()
    last4 = serializers.CharField()


class OrderSerializer(serializers.ModelSerializer):
    shipping_address = AddressSerializer()
    lines = OrderLineSerializer(many=True)
    payment = PaymentSummarySerializer()

    class Meta:
        model = Order
        fields = (
            "number",
            "status",
            "email",
            "shipping_address",
            "lines",
            "subtotal",
            "shipping",
            "tax",
            "total",
            "payment",
            "created_at",
        )


class OrderSummarySerializer(serializers.ModelSerializer):
    item_count = serializers.SerializerMethodField()
    preview_images = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ("number", "status", "total", "item_count", "created_at", "preview_images")

    def get_item_count(self, order) -> int:
        return sum(line.quantity for line in order.lines.all())

    def get_preview_images(self, order) -> list[str]:
        return [line.image for line in order.lines.all() if line.image][:4]
