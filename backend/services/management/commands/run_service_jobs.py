import logging
from datetime import timedelta
from time import sleep

from django.conf import settings
from django.core.mail import send_mail
from django.core.management import BaseCommand, CommandError, call_command
from django.db import close_old_connections, transaction
from django.utils import timezone

from services.models import BookingNotification, NotificationPreference, WorkerHeartbeat
from services.worker_status import WORKER

logger = logging.getLogger("services.worker")


def backoff(attempts):
    """Minutes to wait before the next attempt: 2, 4, 8 … capped at an hour."""
    return min(2 ** min(attempts, 10), 60)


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
            self.cycle(options)
            if not interval:
                return
            sleep(interval)
            close_old_connections()

    def cycle(self, options):
        started = timezone.now()
        error = ""
        stats = {}
        try:
            call_command("expire_service_bookings", stdout=self.stdout)
            stats = self.deliver()
            if options["calendar_directory"]:
                call_command(
                    "sync_service_calendars",
                    options["calendar_directory"],
                    stdout=self.stdout,
                    stderr=self.stderr,
                )
        except Exception as exc:  # The loop must survive one bad cycle.
            error = type(exc).__name__
            logger.exception("Service job cycle failed")
            self.stderr.write(f"Service job cycle failed: {error}")
        WorkerHeartbeat.objects.update_or_create(
            name=WORKER,
            defaults={
                "last_run_at": started,
                "last_error": error,
                "details": stats,
                **({} if error else {"last_success_at": started}),
            },
        )

    def deliver(self):
        stats = {"sent": 0, "retrying": 0, "failed": 0, "skipped": 0}
        ids = list(
            BookingNotification.objects.filter(
                status__in=(BookingNotification.Status.QUEUED, BookingNotification.Status.RETRYING),
                next_attempt__lte=timezone.now(),
            )
            .order_by("next_attempt")
            .values_list("pk", flat=True)[:100]
        )
        for pk in ids:
            with transaction.atomic():
                row = (
                    BookingNotification.objects.select_for_update()
                    .select_related("event", "recipient")
                    .get(pk=pk)
                )
                now = timezone.now()
                if (
                    row.sent_at
                    or row.next_attempt > now
                    or row.status
                    in (
                        BookingNotification.Status.SKIPPED,
                        BookingNotification.Status.FAILED,
                    )
                ):
                    continue
                preference = NotificationPreference.objects.filter(user=row.recipient).first()
                if preference and not preference.email_updates:
                    row.status = BookingNotification.Status.SKIPPED
                    row.save(update_fields=["status"])
                    stats["skipped"] += 1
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
                except Exception as exc:
                    # Exception text can include addresses, so store the type only.
                    row.last_error = type(exc).__name__[:200]
                    if row.attempts >= BookingNotification.MAX_ATTEMPTS:
                        row.status = BookingNotification.Status.FAILED
                        stats["failed"] += 1
                    else:
                        row.status = BookingNotification.Status.RETRYING
                        row.next_attempt = now + timedelta(minutes=backoff(row.attempts))
                        stats["retrying"] += 1
                    # Log identifiers only: never addresses, notes or message bodies.
                    logger.warning(
                        "Notification %s attempt %s deferred: %s",
                        pk,
                        row.attempts,
                        type(exc).__name__,
                    )
                    self.stderr.write(f"Appointment notification {pk} deferred.")
                else:
                    row.sent_at = now
                    row.status = BookingNotification.Status.SENT
                    row.last_error = ""
                    stats["sent"] += 1
                row.save(
                    update_fields=["attempts", "next_attempt", "sent_at", "status", "last_error"]
                )
        return stats
