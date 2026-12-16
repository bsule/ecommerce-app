from datetime import timedelta

import stripe
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from orders.models import Order
from orders.stripe_checkout import settle_payment, stripe_intents


class Command(BaseCommand):
    help = "Cancel unpaid Stripe test orders older than 30 minutes and release stock."

    def handle(self, *args, **options):
        intents = stripe_intents()
        cutoff = timezone.now() - timedelta(minutes=30)
        pending = Order.objects.filter(
            status=Order.Status.PENDING,
            stripe_intent_id__isnull=False,
            created_at__lt=cutoff,
        )
        failed = 0
        for order in pending.iterator():
            try:
                intent = intents.retrieve(order.stripe_intent_id)
                if intent.status in {
                    "requires_payment_method",
                    "requires_confirmation",
                    "requires_action",
                }:
                    intent = intents.cancel(order.stripe_intent_id)
                settle_payment(intent)
            except stripe.StripeError:
                failed += 1
                self.stderr.write(f"Could not reconcile order {order.number}.")
        if failed:
            raise CommandError(f"{failed} Stripe test order(s) will need a retry.")
