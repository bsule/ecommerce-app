from datetime import timedelta
from time import sleep

from django.conf import settings
from django.core.mail import send_mail
from django.core.management import BaseCommand, CommandError, call_command
from django.db import close_old_connections, transaction
from django.utils import timezone

from services.models import BookingNotification


class Command(BaseCommand):
    help = "Expire overdue requests and deliver queued appointment emails."

    def add_arguments(self, parser):
        parser.add_argument(
            "--calendar-directory", help="Refresh local provider calendar files each cycle."
        )
        parser.add_argument("--interval", type=int, default=0, help="Repeat every N seconds.")

    def handle(self, *args, **options):
        interval = options["interval"]
        if interval < 0:
            raise CommandError("--interval cannot be negative.")
        while True:
            call_command("expire_service_bookings", stdout=self.stdout)
            self.deliver()
            if options["calendar_directory"]:
                call_command(
                    "sync_service_calendars",
                    options["calendar_directory"],
                    stdout=self.stdout,
                    stderr=self.stderr,
                )
            if not interval:
                return
            sleep(interval)
            close_old_connections()

    def deliver(self):
        ids = list(
            BookingNotification.objects.filter(
                sent_at__isnull=True, next_attempt__lte=timezone.now()
            )
            .order_by("next_attempt")
            .values_list("pk", flat=True)[:100]
        )
        for pk in ids:
            with transaction.atomic():
                row = (
                    BookingNotification.objects.select_for_update()
                    .select_related(
                        "event",
                        "recipient",
                    )
                    .get(pk=pk)
                )
                now = timezone.now()
                if row.sent_at or row.next_attempt > now:
                    continue
                row.attempts += 1
                try:
                    if not row.recipient.email:
                        raise ValueError("Recipient has no email address.")
                    count = send_mail(
                        "Your Localstead appointment has an update",
                        "Sign in to Localstead to see your appointment status and any next steps.",
                        settings.DEFAULT_FROM_EMAIL,
                        [row.recipient.email],
                    )
                    if not count:
                        raise RuntimeError("Email backend accepted no messages.")
                except Exception:
                    row.next_attempt = now + timedelta(minutes=min(2 ** min(row.attempts, 10), 60))
                    self.stderr.write(f"Appointment notification {pk} deferred.")
                else:
                    row.sent_at = now
                row.save(update_fields=["attempts", "next_attempt", "sent_at"])
