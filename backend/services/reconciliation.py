"""Checks that each appointment payment agrees with its journal and its booking."""

from datetime import timedelta

from django.db.models import Q, Sum
from django.utils import timezone

from .models import Booking, ServicePayment

STUCK_AFTER = timedelta(hours=1)


def with_journal(payments=None):
    payments = ServicePayment.objects.all() if payments is None else payments
    return payments.annotate(
        journal_charge=Sum(
            "transactions__amount_cents", filter=Q(transactions__action="charge"), default=0
        ),
        journal_refund=Sum(
            "transactions__amount_cents", filter=Q(transactions__action="refund"), default=0
        ),
        journal_paid=Sum(
            "transactions__amount_cents", filter=Q(transactions__action="payout"), default=0
        ),
        journal_reversed=Sum(
            "transactions__amount_cents", filter=Q(transactions__action="reversal"), default=0
        ),
        journal_fee=Sum(
            "transactions__amount_cents", filter=Q(transactions__action="fee"), default=0
        ),
    )


def problems(payment, now=None):
    """Human-readable mismatches for one payment annotated by ``with_journal``."""
    now = now or timezone.now()
    found = []
    if payment.captured_cents != payment.journal_charge:
        found.append(
            f"Captured {payment.captured_cents}¢ but the journal records "
            f"{payment.journal_charge}¢ of charges."
        )
    if payment.refunded_cents != payment.journal_refund:
        found.append(
            f"Refunded {payment.refunded_cents}¢ but the journal records "
            f"{payment.journal_refund}¢ of refunds."
        )
    journal_payout = payment.journal_paid - payment.journal_reversed
    if payment.paid_out_cents != journal_payout:
        found.append(
            f"Paid out {payment.paid_out_cents}¢ but the journal records "
            f"{journal_payout}¢ of payouts."
        )
    if payment.paid_out_cents and payment.platform_fee_cents != payment.journal_fee:
        found.append(
            f"The fee is {payment.platform_fee_cents}¢ but the journal records "
            f"{payment.journal_fee}¢."
        )
    settled = payment.refunded_cents + payment.paid_out_cents + payment.platform_fee_cents
    if settled > payment.captured_cents:
        found.append("Refunds, fees and payouts exceed the amount captured.")
    if payment.paid_out_cents and payment.booking.status != Booking.Status.COMPLETED:
        found.append("Funds were paid out for an appointment that is not completed.")
    stuck = payment.processor_refunds.exclude(status__in=("succeeded", "failed", "canceled"))
    if any(row.created_at and row.created_at < now - STUCK_AFTER for row in stuck):
        found.append("A Stripe refund has been pending for over an hour.")
    if payment.payout_status == ServicePayment.PayoutStatus.FAILED:
        found.append(f"The last payout to the provider failed: {payment.payout_failure}")
    if payment.payout_status == ServicePayment.PayoutStatus.REVERSED:
        found.append("Stripe reversed the provider transfer. Decide how to settle it.")
    return found


def refund_due(payment):
    """Cancelled after payment, with money still held."""
    held = payment.captured_cents - payment.refunded_cents - payment.paid_out_cents
    return (
        payment.booking.status in (Booking.Status.CANCELLED, Booking.Status.DECLINED) and held > 0
    )
