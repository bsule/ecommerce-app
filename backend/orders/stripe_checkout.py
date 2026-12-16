from uuid import UUID

import stripe
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import exceptions, serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from cart.views import get_cart
from core.exceptions import StoreError
from items.models import items

from .models import Order
from .serializers import CheckoutAddressSerializer, OrderSerializer
from .views import checkout_key, create_order, lock_checkout_lines


class StripeUnavailable(StoreError):
    status_code = 503
    default_code = "payment_unavailable"
    default_detail = "Stripe test checkout is unavailable."


class StripePaymentSerializer(serializers.Serializer):
    order = OrderSerializer()
    client_secret = serializers.CharField()


class PaymentConfigSerializer(serializers.Serializer):
    provider = serializers.ChoiceField(choices=["mock", "stripe"])
    publishable_key = serializers.CharField(allow_blank=True)


def stripe_intents():
    if settings.PAYMENTS_PROVIDER != "stripe":
        raise exceptions.NotFound()
    if not (
        settings.STRIPE_SECRET_KEY.startswith(("sk_test_", "rk_test_"))
        and settings.STRIPE_PUBLISHABLE_KEY.startswith("pk_test_")
        and settings.STRIPE_WEBHOOK_SECRET.startswith("whsec_")
    ):
        raise StripeUnavailable()
    return stripe.StripeClient(settings.STRIPE_SECRET_KEY).v1.payment_intents


def payment_response(order, intent, status_code=status.HTTP_200_OK):
    if intent.livemode or not intent.client_secret:
        raise StripeUnavailable()
    response = Response(
        StripePaymentSerializer({"order": order, "client_secret": intent.client_secret}).data,
        status=status_code,
    )
    response["Cache-Control"] = "private, no-store"
    return response


class PaymentConfig(APIView):
    @extend_schema(responses=PaymentConfigSerializer)
    def get(self, request):
        provider = settings.PAYMENTS_PROVIDER
        if provider == "stripe":
            stripe_intents()
        key = settings.STRIPE_PUBLISHABLE_KEY if provider == "stripe" else ""
        return Response({"provider": provider, "publishable_key": key})


class StripePayment(APIView):
    @extend_schema(
        request=CheckoutAddressSerializer,
        responses={200: StripePaymentSerializer, 201: StripePaymentSerializer},
        parameters=[
            OpenApiParameter("Idempotency-Key", UUID, OpenApiParameter.HEADER, required=True)
        ],
    )
    @transaction.atomic
    def post(self, request):
        intents = stripe_intents()
        key = checkout_key(request)
        cart = get_cart(request, lock=True)
        existing = Order.objects.filter(user=request.user, idempotency_key=key).first()
        try:
            if existing:
                if not existing.stripe_intent_id:
                    raise exceptions.ValidationError("This checkout key belongs to a mock order.")
                return payment_response(existing, intents.retrieve(existing.stripe_intent_id))

            serializer = CheckoutAddressSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            lines, products = lock_checkout_lines(cart)
            # Reserve stock while the order is pending. Only Stripe can confirm payment.
            order = create_order(
                request.user,
                cart,
                key,
                serializer.validated_data,
                lines,
                products,
                payment={"brand": "stripe", "last4": ""},
                order_status=Order.Status.PENDING,
            )
            intent = intents.create(
                {
                    "amount": int(order.total * 100),
                    "currency": "usd",
                    "payment_method_types": ["card"],
                },
                options={"idempotency_key": f"ecom-checkout-{request.user.pk}-{key}"},
            )
            order.stripe_intent_id = intent.id
            order.save(update_fields=["stripe_intent_id"])
            return payment_response(order, intent, status.HTTP_201_CREATED)
        except stripe.StripeError as exc:
            raise StripeUnavailable() from exc


class ResumeStripePayment(APIView):
    @extend_schema(responses=StripePaymentSerializer)
    def get(self, request, number: str):
        intents = stripe_intents()
        order = get_object_or_404(
            Order,
            user=request.user,
            number=number,
            status=Order.Status.PENDING,
            stripe_intent_id__isnull=False,
        )
        try:
            intent = intents.retrieve(order.stripe_intent_id)
        except stripe.StripeError as exc:
            raise StripeUnavailable() from exc
        return payment_response(order, intent)


@transaction.atomic
def settle_payment(intent):
    status_map = {"succeeded": Order.Status.PAID, "canceled": Order.Status.CANCELLED}
    status_value = status_map.get(intent.status)
    if not status_value or intent.livemode is not False:
        return
    order = (
        Order.objects.select_for_update()
        .filter(
            stripe_intent_id=intent.id,
            status=Order.Status.PENDING,
        )
        .first()
    )
    if order is None:
        return
    if status_value == Order.Status.PAID and (
        intent.amount_received != int(order.total * 100) or intent.currency != "usd"
    ):
        raise serializers.ValidationError("Payment total or currency does not match this order.")
    # Process product rows in the same order as checkout to avoid lock inversions.
    for line in order.lines.exclude(item_id__isnull=True).order_by("item_id"):
        if status_value == Order.Status.PAID:
            items.objects.filter(pk=line.item_id).update(
                sales_count=F("sales_count") + line.quantity
            )
        else:
            items.objects.filter(pk=line.item_id).update(
                amount_in_stock=F("amount_in_stock") + line.quantity,
            )
    order.status = status_value
    order.save(update_fields=["status"])


class StripeWebhook(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    @extend_schema(exclude=True)
    def post(self, request):
        stripe_intents()
        try:
            event = stripe.Webhook.construct_event(
                request.body,
                request.headers.get("Stripe-Signature", ""),
                settings.STRIPE_WEBHOOK_SECRET,
            )
        except (ValueError, stripe.SignatureVerificationError) as exc:
            raise serializers.ValidationError("Invalid Stripe webhook signature.") from exc
        if event.livemode is False and event.type in {
            "payment_intent.succeeded",
            "payment_intent.canceled",
        }:
            settle_payment(event.data.object)
        return Response(status=status.HTTP_204_NO_CONTENT)
