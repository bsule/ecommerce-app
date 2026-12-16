from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import Booking, ServicePayment, ServicePaymentEvent


class PaymentSnapshot(serializers.ModelSerializer):
    class Meta:
        model = ServicePayment
        fields = ("captured_cents", "refunded_cents", "paid_out_cents")


class PaymentAction(serializers.Serializer):
    action = serializers.ChoiceField(choices=("charge", "decline", "refund", "payout"))
    key = serializers.UUIDField()
    amount_cents = serializers.IntegerField(min_value=1, required=False)


class ServicePaymentView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=PaymentAction, responses=PaymentSnapshot)
    @transaction.atomic
    def post(self, request, pk):
        form = PaymentAction(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        action = data["action"]
        user = request.user

        # Lock the actor for idempotency across appointments and the booking for balance changes.
        type(user).objects.select_for_update().get(pk=user.pk)
        bookings = Booking.objects.select_for_update()
        if action in ("charge", "decline"):
            bookings = bookings.filter(customer=user)
        elif not user.is_staff:
            raise PermissionDenied()
        booking = get_object_or_404(bookings, pk=pk)
        amount = data.get("amount_cents") if action == "refund" else booking.price_cents
        if not amount:
            raise Conflict("Enter a positive amount.")
        prior = (
            ServicePaymentEvent.objects.filter(key=data["key"]).select_related("payment").first()
        )
        if prior:
            if (prior.actor_id, prior.payment.booking_id, prior.action) != (
                user.pk,
                booking.pk,
                action,
            ):
                raise Conflict("This transaction key is already in use.")
            if action == "refund" and amount != prior.amount_cents:
                raise Conflict("This transaction key is already in use.")
            if action == "decline":
                return Response({"detail": "Sandbox payment declined."}, status=402)
            return Response(PaymentSnapshot(prior.payment).data)
        payment = ServicePayment.objects.filter(booking=booking).first()
        if payment and payment.stripe_session_id:
            raise Conflict("Use Stripe to manage this payment.")
        if action in ("charge", "decline"):
            if booking.status not in (Booking.Status.CONFIRMED, Booking.Status.COMPLETED):
                raise Conflict("Only confirmed appointments can be paid.")
            payment, _ = ServicePayment.objects.get_or_create(
                booking=booking, defaults={"captured_cents": 0}
            )
            if payment.captured_cents:
                raise Conflict("This appointment has already been paid.")
            if action == "charge":
                payment.captured_cents = amount
        elif not payment or not payment.captured_cents:
            raise Conflict("There is no captured payment.")
        elif action == "refund":
            if payment.paid_out_cents or amount > payment.captured_cents - payment.refunded_cents:
                raise Conflict("The amount is no longer refundable.")
            payment.refunded_cents += amount
        else:
            if booking.status != Booking.Status.COMPLETED or payment.paid_out_cents:
                raise Conflict("This appointment is not eligible for payout.")
            amount = payment.captured_cents - payment.refunded_cents
            if not amount:
                raise Conflict("There is no remaining balance to pay out.")
            payment.paid_out_cents = amount
        payment.save()
        ServicePaymentEvent.objects.create(
            payment=payment,
            actor=user,
            key=data["key"],
            action=action,
            amount_cents=amount,
        )
        if action == "decline":
            return Response({"detail": "Sandbox payment declined."}, status=402)
        return Response(PaymentSnapshot(payment).data)
