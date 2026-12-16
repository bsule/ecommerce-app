from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from services.models import Booking, BookingEvent, Provider


class Command(BaseCommand):
    help = "Expire overdue service requests and alternate proposals."

    def handle(self, *args, **options):
        now = timezone.now()
        overdue = Q(status=Booking.Status.REQUESTED, deadline__lte=now) | Q(
            proposed_deadline__lte=now
        )
        provider_ids = list(
            Booking.objects.filter(overdue)
            .order_by("provider_id")
            .values_list("provider_id", flat=True)
            .distinct()
        )
        count = 0
        for provider_id in provider_ids:
            with transaction.atomic():
                Provider.objects.select_for_update().get(pk=provider_id)
                for booking in Booking.objects.filter(overdue, provider_id=provider_id):
                    expired = booking.status == Booking.Status.REQUESTED and booking.deadline <= now
                    if expired:
                        booking.status = Booking.Status.EXPIRED
                    booking.proposed_start = None
                    booking.proposed_deadline = None
                    booking.version += 1
                    booking.save(
                        update_fields=["status", "proposed_start", "proposed_deadline", "version"]
                    )
                    BookingEvent.objects.create(
                        booking=booking, action="expire" if expired else "expire_proposal"
                    )
                    count += 1
        self.stdout.write(f"Expired {count} appointments or proposals.")
