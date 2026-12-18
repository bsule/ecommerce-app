import json
from datetime import timedelta
from statistics import mean

from django.core.management.base import BaseCommand, CommandError
from django.db.models import Count, Sum
from django.utils import timezone

from services.models import BookingEvent, DiscoveryMetrics


class Command(BaseCommand):
    help = "Print aggregate pilot booking and dated discovery metrics as JSON."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=30)

    def handle(self, *args, **options):
        days = options["days"]
        if not 1 <= days <= 366:
            raise CommandError("--days must be between 1 and 366.")
        since = timezone.now() - timedelta(days=days)
        searches = DiscoveryMetrics.objects.filter(day__gte=since.date()).aggregate(
            dated_queries=Sum("searches", default=0),
            available_queries=Sum("available_searches", default=0),
        )
        events = BookingEvent.objects.filter(created_at__gte=since)
        requested = dict(events.filter(action="request").values_list("booking_id", "created_at"))
        confirmations = {}
        for booking_id, timestamp in (
            events.filter(action__in=("confirm", "accept"))
            .order_by("created_at")
            .values_list("booking_id", "created_at")
        ):
            if booking_id in requested:
                confirmations.setdefault(booking_id, timestamp)
        delays = [
            (timestamp - requested[booking_id]).total_seconds() / 60
            for booking_id, timestamp in confirmations.items()
        ]
        self.stdout.write(
            json.dumps(
                {
                    **searches,
                    "booking_requests": len(requested),
                    "confirmed_requests": len(confirmations),
                    "confirmation_rate": len(confirmations) / len(requested) if requested else None,
                    "mean_minutes_to_confirmation": round(mean(delays), 1) if delays else None,
                    "completed": events.filter(action="complete").count(),
                    "cancelled": events.filter(action="cancel").count(),
                    "cancellation_reasons": {
                        row["reason"] or "unspecified": row["count"]
                        for row in events.filter(action="cancel")
                        .values("reason")
                        .annotate(count=Count("id"))
                    },
                    "declined": events.filter(action="decline").count(),
                },
                indent=2,
            )
        )
