from uuid import NAMESPACE_URL, uuid5

from django.conf import settings

from .models import ServicePayment, ServicePaymentEvent


def platform_fee(net_cents):
    """The platform's share of ``net_cents``, rounded half up to the cent."""
    return (net_cents * settings.SERVICE_PLATFORM_FEE_BPS + 5000) // 10000


def payout_split(payment):
    """Return ``(fee, payout)`` for the money still held on ``payment``."""
    net = payment.captured_cents - payment.refunded_cents
    fee = platform_fee(net)
    return fee, net - fee


def record_payout(payment, actor, fee, amount, key):
    """Write the fee and payout to the journal and mark the provider paid."""
    payment.platform_fee_cents = fee
    payment.paid_out_cents = amount
    payment.payout_status = ServicePayment.PayoutStatus.PAID
    payment.payout_failure = ""
    payment.save(
        update_fields=["platform_fee_cents", "paid_out_cents", "payout_status", "payout_failure"]
    )
    if fee:
        ServicePaymentEvent.objects.create(
            payment=payment,
            actor=actor,
            action="fee",
            amount_cents=fee,
            key=uuid5(NAMESPACE_URL, f"localstead/fee/{key}"),
        )
    ServicePaymentEvent.objects.create(
        payment=payment, actor=actor, action="payout", amount_cents=amount, key=key
    )


def suggested_refund(payment):
    """What policy allows refunding now, from the booking's snapshotted terms.

    Declined and cancelled appointments refund everything still held. Requested and
    confirmed appointments are not refunded until they are cancelled. Completed work is not
    refunded unless staff override with a reason.
    """
    from .models import Booking

    held = payment.captured_cents - payment.refunded_cents - payment.paid_out_cents
    if payment.booking.status in (Booking.Status.CANCELLED, Booking.Status.DECLINED):
        return max(held, 0)
    return 0
