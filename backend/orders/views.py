from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID, uuid4

from django.conf import settings
from django.db import transaction
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import exceptions, generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from cart.views import InsufficientStock, get_cart
from core.exceptions import StoreError
from items.models import items
from items.serializers import media_url

from .models import Order, OrderLine
from .serializers import (
    OrderSerializer,
    OrderSummarySerializer,
    PlaceOrderSerializer,
    QuoteSerializer,
)


class EmptyCart(StoreError):
    status_code = 400
    default_code = "cart_empty"
    default_detail = "Your cart is empty."


class CardDeclined(StoreError):
    status_code = 400
    default_code = "card_declined"
    default_detail = "Your card was declined."


def calculate_quote(lines):
    if not lines:
        raise EmptyCart()
    subtotal = sum(line.total_price() for line in lines)
    shipping = settings.FLAT_SHIPPING if subtotal < settings.FREE_SHIPPING_THRESHOLD else Decimal(0)
    tax = (subtotal * settings.TAX_RATE).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {
        "subtotal": subtotal,
        "shipping": shipping,
        "tax": tax,
        "total": subtotal + shipping + tax,
        "free_shipping_threshold": settings.FREE_SHIPPING_THRESHOLD,
        "item_count": sum(line.quantity for line in lines),
    }


def card_brand(number):
    if number.startswith("4"):
        return "visa"
    if 51 <= int(number[:2]) <= 55:
        return "mastercard"
    if number.startswith(("34", "37")):
        return "amex"
    return "card"


def checkout_key(request):
    try:
        return UUID(request.headers.get("Idempotency-Key", ""))
    except ValueError as exc:
        raise exceptions.ValidationError({"idempotency_key": ["Provide a UUID."]}) from exc


def lock_checkout_lines(cart):
    lines = list(cart.items.all())
    if not lines:
        raise EmptyCart()
    products = {
        item.pk: item
        for item in items.objects.select_for_update()
        .filter(pk__in=[line.item_id for line in lines])
        .order_by("pk")
    }
    for line in lines:
        item = products[line.item_id]
        if not item.is_active or line.quantity > item.amount_in_stock:
            raise InsufficientStock(item.amount_in_stock if item.is_active else 0)
        line.item = item
    return lines, products


def create_order(
    user, cart, key, data, lines, products, *, payment, order_status=Order.Status.PAID
):
    quote = calculate_quote(lines)
    order = Order.objects.create(
        user=user,
        number=f"EC-{uuid4().hex[:12].upper()}",
        idempotency_key=key,
        email=data["email"],
        shipping_address=data["shipping_address"],
        payment=payment,
        status=order_status,
        **{key: quote[key] for key in ("subtotal", "shipping", "tax", "total")},
    )
    snapshots = []
    for line in lines:
        item = line.item
        item.amount_in_stock -= line.quantity
        if order_status == Order.Status.PAID:
            item.sales_count += line.quantity
        snapshots.append(
            OrderLine(
                order=order,
                item=item,
                slug=item.slug,
                name=item.name,
                image=media_url(item.image),
                unit_price=item.price,
                quantity=line.quantity,
                line_total=line.total_price(),
            )
        )
    items.objects.bulk_update(products.values(), ["amount_in_stock", "sales_count"])
    OrderLine.objects.bulk_create(snapshots)
    cart.items.all().delete()
    cart.save(update_fields=["updated_at"])
    return order


class QuoteView(APIView):
    @extend_schema(responses=QuoteSerializer)
    def get(self, request):
        cart = get_cart(request)
        lines = list(cart.items.filter(item__is_active=True).select_related("item"))
        return Response(QuoteSerializer(calculate_quote(lines)).data)


class OrdersView(generics.ListCreateAPIView):
    serializer_class = OrderSummarySerializer
    queryset = Order.objects.none()

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).prefetch_related("lines")

    @extend_schema(
        request=PlaceOrderSerializer,
        responses={200: OrderSerializer, 201: OrderSerializer},
        parameters=[
            OpenApiParameter("Idempotency-Key", UUID, OpenApiParameter.HEADER, required=True)
        ],
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        if settings.PAYMENTS_PROVIDER != "mock":
            raise exceptions.MethodNotAllowed("POST", detail="Use Stripe test checkout.")
        key = checkout_key(request)
        cart = get_cart(request, lock=True)
        existing = self.get_queryset().filter(idempotency_key=key).first()
        if existing:
            return Response(OrderSerializer(existing).data)
        serializer = PlaceOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        lines, products = lock_checkout_lines(cart)
        card_number = data["payment"]["card_number"]
        if card_number == "4000000000000002":
            raise CardDeclined()
        order = create_order(
            request.user,
            cart,
            key,
            data,
            lines,
            products,
            payment={"brand": card_brand(card_number), "last4": card_number[-4:]},
        )
        return Response(OrderSerializer(order).data, status=status.HTTP_201_CREATED)


class OrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    queryset = Order.objects.none()
    lookup_field = "number"

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).prefetch_related("lines")
