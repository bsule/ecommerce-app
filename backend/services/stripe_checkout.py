from uuid import NAMESPACE_URL, uuid5

import stripe
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import Booking, ServicePayment, ServicePaymentEvent


class ProcessorUnavailable(APIException):
    status_code = 503
    default_detail = "Stripe test checkout is temporarily unavailable."


def test_client():
    key = settings.SERVICE_STRIPE_TEST_KEY
    if not key.startswith(("sk_test_", "rk_test_")):
        raise ProcessorUnavailable()
    return stripe.StripeClient(key, max_network_retries=2).v1


class CheckoutLink(serializers.Serializer):
    url = serializers.URLField()


@transaction.atomic
def capture_session(session):
    payment = ServicePayment.objects.filter(stripe_session_id=session.id).first()
    if not payment:
        return
    booking = Booking.objects.select_for_update().get(pk=payment.booking_id)
    payment.refresh_from_db()
    if payment.stripe_session_id != session.id or payment.captured_cents:
        return
    if session.payment_status != "paid":
        return
    if (
        session.livemode
        or session.amount_total != booking.price_cents
        or session.currency != "usd"
        or not session.payment_intent
    ):
        raise ValidationError("Unexpected checkout settlement.")
    payment.captured_cents = session.amount_total
    payment.stripe_intent_id = session.payment_intent
    payment.save(update_fields=["captured_cents", "stripe_intent_id"])
    ServicePaymentEvent.objects.create(
        payment=payment,
        actor=booking.customer,
        action="charge",
        amount_cents=session.amount_total,
        key=uuid5(NAMESPACE_URL, f"localstead/stripe/{session.id}"),
    )


class StripeAppointmentCheckout(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses=CheckoutLink)
    @transaction.atomic
    def post(self, request, pk):
        booking = get_object_or_404(
            Booking.objects.select_for_update(), pk=pk, customer=request.user
        )
        if (
            booking.status not in (Booking.Status.CONFIRMED, Booking.Status.COMPLETED)
            or not booking.price_cents
        ):
            raise Conflict("This appointment is not payable.")
        sessions = test_client().checkout.sessions
        payment, _ = ServicePayment.objects.get_or_create(
            booking=booking, defaults={"captured_cents": 0}
        )
        if payment.captured_cents:
            raise Conflict("This appointment has already been paid.")
        try:
            if payment.stripe_session_id:
                session = sessions.retrieve(payment.stripe_session_id)
                if session.payment_status == "paid":
                    capture_session(session)
                    return Response({"url": f"{settings.SERVICE_WEB_ORIGIN}/services/appointments"})
                if session.status == "open" and session.url:
                    return Response(CheckoutLink(session).data)
                if session.status != "expired":
                    raise Conflict("This checkout is awaiting settlement.")
                payment.checkout_attempt += 1
            origin = settings.SERVICE_WEB_ORIGIN.rstrip("/")
            session = sessions.create(
                {
                    "mode": "payment",
                    "payment_method_types": ["card"],
                    "success_url": f"{origin}/services/appointments",
                    "cancel_url": f"{origin}/services/appointments",
                    "line_items": [
                        {
                            "quantity": 1,
                            "price_data": {
                                "currency": "usd",
                                "unit_amount": booking.price_cents,
                                "product_data": {"name": booking.title},
                            },
                        }
                    ],
                },
                options={
                    "idempotency_key": f"localstead-appointment-{booking.pk}-{payment.checkout_attempt}"
                },
            )
        except stripe.StripeError as error:
            raise ProcessorUnavailable() from error
        if session.livemode or not session.url:
            raise ProcessorUnavailable()
        payment.stripe_session_id = session.id
        payment.save(update_fields=["stripe_session_id", "checkout_attempt"])
        return Response(CheckoutLink(session).data)


class StripeAppointmentWebhook(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(exclude=True)
    def post(self, request):
        secret = settings.SERVICE_STRIPE_WEBHOOK_SECRET
        if not secret.startswith("whsec_"):
            raise ProcessorUnavailable()
        try:
            event = stripe.Webhook.construct_event(
                request.body,
                request.headers.get("Stripe-Signature", ""),
                secret,
            )
        except (ValueError, stripe.SignatureVerificationError) as error:
            raise ValidationError("Invalid Stripe webhook.") from error
        if not event.livemode and event.type in (
            "checkout.session.completed",
            "checkout.session.async_payment_succeeded",
        ):
            capture_session(event.data.object)
        if not event.livemode and event.type in (
            "refund.created",
            "refund.updated",
            "refund.failed",
        ):
            from .stripe_refunds import settle_refund

            settle_refund(event.data.object)
        return Response(status=204)
