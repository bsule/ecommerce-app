from django.core.management import BaseCommand, CommandError
from django.db.models import Q, Sum

from services.models import ServicePayment


class Command(BaseCommand):
    help = "Verify sandbox service payment balances against the transaction journal."

    def handle(self, *args, **options):
        payments = ServicePayment.objects.annotate(
            journal_charge=Sum(
                "transactions__amount_cents", filter=Q(transactions__action="charge"), default=0
            ),
            journal_refund=Sum(
                "transactions__amount_cents", filter=Q(transactions__action="refund"), default=0
            ),
            journal_payout=Sum(
                "transactions__amount_cents", filter=Q(transactions__action="payout"), default=0
            ),
        )
        mismatches = [
            payment.pk
            for payment in payments
            if (payment.captured_cents, payment.refunded_cents, payment.paid_out_cents)
            != (payment.journal_charge, payment.journal_refund, payment.journal_payout)
        ]
        if mismatches:
            raise CommandError(f"Journal mismatch on payments: {mismatches}")
        self.stdout.write(f"Reconciled {len(payments)} sandbox payments.")
