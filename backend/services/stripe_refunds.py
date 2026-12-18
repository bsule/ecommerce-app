from uuid import UUID

import stripe
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import Booking, ProcessorRefund, ServicePayment, ServicePaymentEvent
from .permissions import CanManageMarketplace
from .stripe_checkout import ProcessorUnavailable, test_client

TERMINAL = {"succeeded", "failed", "canceled"}


class RefundWrite(serializers.Serializer):
    amount_cents = serializers.IntegerField(min_value=1)
    key = serializers.UUIDField()
    reason = serializers.CharField(
        max_length=400, help_text="Why staff are refunding. Recorded in the payment journal."
    )


class RefundStatus(serializers.Serializer):
    status = serializers.CharField()


@transaction.atomic
def reserve_refund(actor, booking_id, key, amount_cents, reason=""):
    booking = get_object_or_404(Booking.objects.select_for_update(), pk=booking_id)
    payment = get_object_or_404(ServicePayment, booking=booking, stripe_intent_id__isnull=False)
    prior = ProcessorRefund.objects.filter(key=key).first()
    if prior:
        if (prior.payment_id, prior.actor_id, prior.amount_cents) != (
            payment.pk,
            actor.pk,
            amount_cents,
        ):
            raise Conflict("This refund key was already used.", "idempotency_conflict")
        return prior
    pending = payment.processor_refunds.exclude(status__in=TERMINAL)
    # Resume an existing operation after an interrupted request.
    if existing := pending.first():
        if existing.amount_cents == amount_cents:
            return existing
        raise Conflict("Wait for the existing refund to settle.")
    if (
        payment.paid_out_cents
        or payment.stripe_transfer_pending_cents
        or amount_cents > payment.captured_cents - payment.refunded_cents
    ):
        raise Conflict("That amount is no longer refundable.")
    return ProcessorRefund.objects.create(
        payment=payment,
        actor=actor,
        key=key,
        amount_cents=amount_cents,
        reason=reason,
    )


@transaction.atomic
def settle_refund(refund):
    try:
        key = UUID(refund.metadata.get("localstead_refund", ""))
    except (ValueError, TypeError):
        return None
    booking_id = (
        ProcessorRefund.objects.filter(key=key)
        .values_list("payment__booking_id", flat=True)
        .first()
    )
    if booking_id is None:
        return None
    Booking.objects.select_for_update().get(pk=booking_id)
    row = ProcessorRefund.objects.select_related("payment").get(key=key)
    if (
        refund.livemode
        or refund.currency != "usd"
        or refund.amount != row.amount_cents
        or refund.payment_intent != row.payment.stripe_intent_id
    ):
        raise ValidationError("Unexpected Stripe refund.")
    if row.stripe_id and row.stripe_id != refund.id:
        raise ValidationError("Unexpected Stripe refund ID.")
    if row.status in TERMINAL:
        return row
    if refund.status not in TERMINAL | {"pending", "requires_action"}:
        raise ValidationError("Unexpected Stripe refund status.")
    row.stripe_id = refund.id
    row.status = refund.status
    row.save(update_fields=["stripe_id", "status"])
    if row.status == "succeeded":
        payment = row.payment
        payment.refunded_cents += row.amount_cents
        payment.save(update_fields=["refunded_cents"])
        ServicePaymentEvent.objects.create(
            payment=payment,
            actor=row.actor,
            key=row.key,
            action="refund",
            amount_cents=row.amount_cents,
            note=row.reason,
        )
    return row


class StripeAppointmentRefund(APIView):
    permission_classes = [CanManageMarketplace]

    @extend_schema(request=RefundWrite, responses=RefundStatus)
    def post(self, request, pk):
        form = RefundWrite(data=request.data)
        form.is_valid(raise_exception=True)
        refunds = test_client().refunds
        row = reserve_refund(request.user, pk, **form.validated_data)
        if row.status not in TERMINAL:
            try:
                refund = (
                    refunds.retrieve(row.stripe_id)
                    if row.stripe_id
                    else refunds.create(
                        {
                            "payment_intent": row.payment.stripe_intent_id,
                            "amount": row.amount_cents,
                            "metadata": {"localstead_refund": str(row.key)},
                        },
                        options={"idempotency_key": f"localstead-refund-{row.key}"},
                    )
                )
            except stripe.StripeError as error:
                raise ProcessorUnavailable() from error
            row = settle_refund(refund)
            if row is None:
                raise ProcessorUnavailable()
        return Response(RefundStatus(row).data)
