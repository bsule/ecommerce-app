from uuid import UUID

from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import exceptions
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.exceptions import StoreError
from items.views import catalog

from .models import Cart, CartItem
from .serializers import (
    AddLineSerializer,
    CartSerializer,
    MergeSerializer,
    SetQuantitySerializer,
    serialize_cart,
)


class InsufficientStock(StoreError):
    status_code = 400
    default_code = "insufficient_stock"
    default_detail = "The requested quantity exceeds available stock."

    def __init__(self, available):
        super().__init__(details={"available": available})


def get_cart(request, *, lock=False, create_guest=False):
    queryset = Cart.objects.select_for_update() if lock else Cart.objects
    if request.user.is_authenticated:
        cart, _ = queryset.get_or_create(user=request.user)
        return cart

    cart = None
    token = request.headers.get("X-Cart-Token")
    if token:
        try:
            cart = queryset.filter(user__isnull=True, token=UUID(token)).first()
        except ValueError:
            pass
    if cart is None and create_guest:
        cart = Cart.objects.create()
    return cart


class CartView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=CartSerializer)
    def get(self, request):
        return Response(serialize_cart(get_cart(request)))

    @extend_schema(responses=CartSerializer)
    @transaction.atomic
    def delete(self, request):
        cart = get_cart(request, lock=True)
        if cart:
            cart.items.all().delete()
            cart.save(update_fields=["updated_at"])
        return Response(serialize_cart(cart))


class AddLineView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=AddLineSerializer, responses=CartSerializer)
    @transaction.atomic
    def post(self, request):
        serializer = AddLineSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = get_cart(request, lock=True, create_guest=True)
        item = get_object_or_404(catalog(), pk=serializer.validated_data["item_id"])
        existing = cart.items.filter(item=item).first()
        quantity = serializer.validated_data["quantity"] + (existing.quantity if existing else 0)
        if quantity > item.amount_in_stock:
            raise InsufficientStock(item.amount_in_stock)
        CartItem.objects.update_or_create(cart=cart, item=item, defaults={"quantity": quantity})
        cart.save(update_fields=["updated_at"])
        return Response(serialize_cart(cart))


class CartLineView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=SetQuantitySerializer, responses=CartSerializer)
    @transaction.atomic
    def patch(self, request, item_id: int):
        serializer = SetQuantitySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = get_cart(request, lock=True)
        if cart is None:
            raise exceptions.NotFound()
        line = get_object_or_404(cart.items.select_related("item"), item_id=item_id)
        quantity = serializer.validated_data["quantity"]
        if quantity == 0:
            line.delete()
        else:
            if not line.item.is_active or quantity > line.item.amount_in_stock:
                raise InsufficientStock(line.item.amount_in_stock if line.item.is_active else 0)
            line.quantity = quantity
            line.save(update_fields=["quantity"])
        cart.save(update_fields=["updated_at"])
        return Response(serialize_cart(cart))

    @extend_schema(responses=CartSerializer)
    @transaction.atomic
    def delete(self, request, item_id: int):
        cart = get_cart(request, lock=True)
        if cart and cart.items.filter(item_id=item_id).delete()[0]:
            cart.save(update_fields=["updated_at"])
        return Response(serialize_cart(cart))


class MergeCartView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=MergeSerializer, responses=CartSerializer)
    @transaction.atomic
    def post(self, request):
        serializer = MergeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = get_cart(request, lock=True)
        guest = (
            Cart.objects.select_for_update()
            .filter(
                user__isnull=True,
                token=serializer.validated_data["token"],
            )
            .first()
        )
        if guest:
            for line in guest.items.filter(item__is_active=True).select_related("item"):
                current = cart.items.filter(item=line.item).first()
                capped = min(
                    line.item.amount_in_stock, line.quantity + (current.quantity if current else 0)
                )
                if capped:
                    CartItem.objects.update_or_create(
                        cart=cart, item=line.item, defaults={"quantity": capped}
                    )
                elif current:
                    current.delete()
            guest.delete()
            cart.save(update_fields=["updated_at"])
        return Response(serialize_cart(cart))
