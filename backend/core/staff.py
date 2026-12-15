from decimal import Decimal

from django.db.models import Avg, Count, Sum
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from items.models import items
from orders.models import Order
from orders.serializers import OrderSerializer


class StaffProductSerializer(serializers.ModelSerializer):
    stock = serializers.IntegerField(source="amount_in_stock", min_value=0)

    class Meta:
        model = items
        fields = ("id", "slug", "name", "price", "stock", "is_active")
        read_only_fields = ("id", "slug", "name")

    def validate_price(self, price):
        compare_at_price = self.instance.compare_at_price if self.instance else None
        if compare_at_price is not None and price >= compare_at_price:
            raise serializers.ValidationError("Price must be below the existing comparison price.")
        return price


class Products(generics.ListAPIView):
    permission_classes = [IsAdminUser]
    serializer_class = StaffProductSerializer
    queryset = items.objects.order_by("name", "pk")


class Product(generics.UpdateAPIView):
    permission_classes = [IsAdminUser]
    serializer_class = StaffProductSerializer
    queryset = items.objects.all()
    http_method_names = ["patch", "options"]


class StaffOrders(generics.ListAPIView):
    permission_classes = [IsAdminUser]
    serializer_class = OrderSerializer
    queryset = Order.objects.prefetch_related("lines").all()


class ShipOrderSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[Order.Status.SHIPPED])


class ShipOrder(generics.GenericAPIView):
    permission_classes = [IsAdminUser]
    serializer_class = ShipOrderSerializer
    queryset = Order.objects.all()
    lookup_field = "number"

    @extend_schema(responses=OrderSerializer)
    def patch(self, request, number: str):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = self.get_object()
        changed = (
            self.get_queryset()
            .filter(pk=order.pk, status=Order.Status.PAID)
            .update(
                status=Order.Status.SHIPPED,
            )
        )
        order.refresh_from_db()
        if not changed and order.status != Order.Status.SHIPPED:
            raise serializers.ValidationError({"status": "Only paid orders can be shipped."})
        return Response(OrderSerializer(order).data)


class StaffStatsSerializer(serializers.Serializer):
    revenue = serializers.DecimalField(max_digits=18, decimal_places=2)
    orders = serializers.IntegerField()
    average_order = serializers.DecimalField(max_digits=18, decimal_places=2)
    top_products = StaffProductSerializer(many=True)


class StaffStats(APIView):
    permission_classes = [IsAdminUser]

    @extend_schema(responses=StaffStatsSerializer)
    def get(self, request):
        settled = Order.objects.filter(
            status__in=[Order.Status.PAID, Order.Status.SHIPPED, Order.Status.DELIVERED],
        )
        stats = settled.aggregate(
            revenue=Sum("total", default=Decimal(0)),
            orders=Count("pk"),
            average_order=Avg("total", default=Decimal(0)),
        )
        stats["top_products"] = items.objects.filter(sales_count__gt=0).order_by(
            "-sales_count", "pk"
        )[:5]
        return Response(StaffStatsSerializer(stats).data)


class BulkVisibilitySerializer(serializers.Serializer):
    ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        max_length=250,
    )
    is_active = serializers.BooleanField()


class BulkVisibilityResultSerializer(serializers.Serializer):
    updated = serializers.IntegerField()


class BulkVisibility(APIView):
    permission_classes = [IsAdminUser]

    @extend_schema(request=BulkVisibilitySerializer, responses=BulkVisibilityResultSerializer)
    def patch(self, request):
        serializer = BulkVisibilitySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data
        updated = items.objects.filter(pk__in=payload["ids"]).update(is_active=payload["is_active"])
        return Response({"updated": updated})
