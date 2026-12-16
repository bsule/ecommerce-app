from django.core.management import BaseCommand, CommandError

from services.reconciliation import problems, with_journal


class Command(BaseCommand):
    help = "Check service payments against their journal, refunds and bookings."

    def handle(self, *args, **options):
        payments = with_journal().select_related("booking").prefetch_related("processor_refunds")
        mismatches = {payment.pk: found for payment in payments if (found := problems(payment))}
        if mismatches:
            for pk, found in mismatches.items():
                for problem in found:
                    self.stderr.write(f"Payment {pk}: {problem}")
            raise CommandError(f"Journal mismatch on payments: {sorted(mismatches)}")
        self.stdout.write(f"Reconciled {len(payments)} sandbox payments.")
