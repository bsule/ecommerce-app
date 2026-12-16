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
from .models import Booking, ProcessorEvent, ServicePayment, ServicePaymentEvent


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
    payment.charge_failure = ""
    payment.save(update_fields=["captured_cents", "stripe_intent_id", "charge_failure"])
    ServicePaymentEvent.objects.create(
        payment=payment,
        actor=booking.customer,
        action="charge",
        amount_cents=session.amount_total,
        key=uuid5(NAMESPACE_URL, f"localstead/stripe/{session.id}"),
    )


FAILURE_MESSAGES = {
    "checkout.session.expired": "The checkout expired before payment. Start a new one.",
    "checkout.session.async_payment_failed": "The payment did not go through. Try again.",
}


@transaction.atomic
def fail_session(session, event_type):
    payment = (
        ServicePayment.objects.select_for_update().filter(stripe_session_id=session.id).first()
    )
    if payment and not payment.captured_cents:
        payment.charge_failure = FAILURE_MESSAGES[event_type]
        payment.save(update_fields=["charge_failure"])


@transaction.atomic
def reverse_transfer(transfer):
    payment = (
        ServicePayment.objects.select_for_update().filter(stripe_transfer_id=transfer.id).first()
    )
    if not payment or transfer.livemode:
        return
    reversed_cents = min(transfer.amount_reversed, payment.paid_out_cents)
    already = sum(
        payment.transactions.filter(action="reversal").values_list("amount_cents", flat=True)
    )
    change = reversed_cents - already
    if change <= 0:
        return
    payment.paid_out_cents -= change
    payment.payout_status = ServicePayment.PayoutStatus.REVERSED
    payment.payout_failure = "Stripe reversed the transfer to the provider."
    payment.save(update_fields=["paid_out_cents", "payout_status", "payout_failure"])
    ServicePaymentEvent.objects.create(
        payment=payment,
        actor=payment.booking.customer,
        action="reversal",
        amount_cents=change,
        key=uuid5(NAMESPACE_URL, f"localstead/stripe/{transfer.id}/reversed/{reversed_cents}"),
        note="Stripe transfer reversal",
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
            payment.charge_failure = ""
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
        payment.save(update_fields=["stripe_session_id", "checkout_attempt", "charge_failure"])
        return Response(CheckoutLink(session).data)


def handle_event(event):
    target = event.data.object
    if event.type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        capture_session(target)
    elif event.type in FAILURE_MESSAGES:
        fail_session(target, event.type)
    elif event.type in ("refund.created", "refund.updated", "refund.failed"):
        from .stripe_refunds import settle_refund

        settle_refund(target)
    elif event.type == "transfer.reversed":
        reverse_transfer(target)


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
        if event.livemode:
            return Response(status=204)
        with transaction.atomic():
            # Stripe redelivers events. Handle each one once; a failure rolls this row back
            # so Stripe's retry is processed.
            _, new = ProcessorEvent.objects.get_or_create(
                stripe_id=event.id, defaults={"type": event.type}
            )
            if new:
                handle_event(event)
        return Response(status=204)
