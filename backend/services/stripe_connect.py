from urllib.parse import quote
from uuid import NAMESPACE_URL, uuid5

import stripe
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict, provider_for
from .fees import payout_split, record_payout
from .models import Booking, ProviderProcessorAccount, ServicePayment
from .permissions import CanManageMarketplace
from .stripe_checkout import CheckoutLink, ProcessorUnavailable, test_client


class ConnectStatus(serializers.Serializer):
    configured = serializers.BooleanField()
    connected = serializers.BooleanField()
    transfers_ready = serializers.BooleanField()


class ProviderConnectView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=ConnectStatus)
    def get(self, request, slug):
        provider = provider_for(request.user, slug, roles=("owner",))
        account = getattr(provider, "processor_account", None)
        configured = settings.SERVICE_STRIPE_TEST_KEY.startswith(("sk_test_", "rk_test_"))
        ready = False
        if account and configured:
            try:
                remote = test_client().accounts.retrieve(account.stripe_id)
                ready = remote.details_submitted and remote.capabilities.transfers == "active"
            except stripe.StripeError as error:
                raise ProcessorUnavailable() from error
        return Response(
            ConnectStatus(
                {
                    "configured": configured,
                    "connected": account is not None,
                    "transfers_ready": ready,
                }
            ).data
        )

    @extend_schema(request=None, responses=CheckoutLink)
    @transaction.atomic
    def post(self, request, slug):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        if not provider.approved:
            raise Conflict("The workshop must be approved first.")
        api = test_client()
        account = getattr(provider, "processor_account", None)
        try:
            if not account:
                remote = api.accounts.create(
                    {
                        "type": "express",
                        "country": "US",
                        "capabilities": {"transfers": {"requested": True}},
                    },
                    options={"idempotency_key": f"localstead-provider-{provider.pk}"},
                )
                account = ProviderProcessorAccount.objects.create(
                    provider=provider, stripe_id=remote.id
                )
            destination = f"{settings.SERVICE_WEB_ORIGIN.rstrip('/')}/services/workspace/{quote(slug, safe='')}"
            link = api.account_links.create(
                {
                    "account": account.stripe_id,
                    "refresh_url": destination,
                    "return_url": destination,
                    "type": "account_onboarding",
                }
            )
        except stripe.StripeError as error:
            raise ProcessorUnavailable() from error
        return Response(CheckoutLink(link).data)


class TransferDetails(serializers.Serializer):
    paid_out_cents = serializers.IntegerField()


class StripeAppointmentTransfer(APIView):
    permission_classes = [CanManageMarketplace]

    @extend_schema(request=None, responses=TransferDetails)
    def post(self, request, pk):
        test_client()
        self.reserve(pk)
        try:
            return self.transfer(request.user, pk)
        except (ProcessorUnavailable, Conflict) as error:
            # Keep the reserved amount so a retry resumes the same transfer, but show staff
            # that the provider has not been paid yet.
            ServicePayment.objects.filter(booking_id=pk, paid_out_cents=0).update(
                payout_status=ServicePayment.PayoutStatus.FAILED,
                payout_failure=str(error.detail)[:400],
            )
            raise

    @transaction.atomic
    def reserve(self, pk):
        booking = get_object_or_404(Booking.objects.select_for_update(), pk=pk)
        payment = get_object_or_404(ServicePayment, booking=booking, stripe_intent_id__isnull=False)
        if payment.paid_out_cents:
            return
        if booking.status != Booking.Status.COMPLETED:
            raise Conflict("Complete the appointment before transferring funds.")
        if payment.processor_refunds.exclude(
            status__in=("succeeded", "failed", "canceled")
        ).exists():
            raise Conflict("Wait for the pending refund to settle.")
        fee, amount = payout_split(payment)
        account = getattr(booking.provider, "processor_account", None)
        if not account or amount <= 0:
            raise Conflict("A connected provider and positive balance are required.")
        if not payment.stripe_transfer_pending_cents:
            try:
                remote = test_client().accounts.retrieve(account.stripe_id)
            except stripe.StripeError as error:
                raise ProcessorUnavailable() from error
            if not remote.details_submitted or remote.capabilities.transfers != "active":
                raise Conflict("The provider cannot receive transfers yet.")
            payment.stripe_transfer_pending_cents = amount
            payment.platform_fee_cents = fee
            payment.payout_status = ServicePayment.PayoutStatus.PENDING
            payment.save(
                update_fields=[
                    "stripe_transfer_pending_cents",
                    "platform_fee_cents",
                    "payout_status",
                ]
            )

    @transaction.atomic
    def transfer(self, actor, pk):
        booking = get_object_or_404(Booking.objects.select_for_update(), pk=pk)
        payment = ServicePayment.objects.get(booking=booking)
        if payment.paid_out_cents:
            return Response(TransferDetails(payment).data)
        account = booking.provider.processor_account
        amount = payment.stripe_transfer_pending_cents
        api = test_client()
        try:
            remote = api.accounts.retrieve(account.stripe_id)
            if not remote.details_submitted or remote.capabilities.transfers != "active":
                raise Conflict("The provider cannot receive transfers yet.")
            intent = api.payment_intents.retrieve(payment.stripe_intent_id)
            if intent.livemode or not intent.latest_charge:
                raise Conflict("No settled test charge is available.")
            transfer = api.transfers.create(
                {
                    "amount": amount,
                    "currency": "usd",
                    "destination": account.stripe_id,
                    "source_transaction": intent.latest_charge,
                },
                options={"idempotency_key": f"localstead-transfer-{payment.pk}"},
            )
        except stripe.StripeError as error:
            raise ProcessorUnavailable() from error
        if (
            transfer.livemode
            or transfer.amount != amount
            or transfer.currency != "usd"
            or transfer.destination != account.stripe_id
        ):
            raise ProcessorUnavailable()
        payment.stripe_transfer_id = transfer.id
        payment.stripe_transfer_pending_cents = 0
        payment.save(update_fields=["stripe_transfer_id", "stripe_transfer_pending_cents"])
        record_payout(
            payment,
            actor,
            payment.platform_fee_cents,
            amount,
            uuid5(NAMESPACE_URL, f"localstead/stripe/{transfer.id}"),
        )
        return Response(TransferDetails(payment).data)
