from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Q
from django.utils import timezone

from .models import Booking


def occupied_interval(start, duration, before, after):
    end = start + timedelta(minutes=duration)
    return end, start - timedelta(minutes=before), end + timedelta(minutes=after)


def resource_slots(listing, first, last, *, booking=None):
    resources = list(
        listing.provider.staff_calendars.filter(enabled=True, membership__isnull=False).order_by(
            "pk"
        )
    )
    if not resources:
        return {None: _slots(listing, first, last, booking=booking)}
    return {
        resource.pk: _slots(listing, first, last, booking=booking, resource=resource)
        for resource in resources
    }


def slots(listing, first, last, *, booking=None):
    return sorted(
        {
            start
            for starts in resource_slots(listing, first, last, booking=booking).values()
            for start in starts
        }
    )


def _slots(listing, first, last, *, booking=None, resource=None):
    now = timezone.now()
    zone = ZoneInfo(listing.provider.timezone)
    windows = dict(listing.provider.calendar_days.values_list("key", "windows"))
    if resource:
        windows.update(resource.windows)
    reservations = list(
        Booking.objects.filter(
            provider=listing.provider,
            status=Booking.Status.CONFIRMED,
            occupied_end__gte=datetime.combine(first, time.min, zone),
            occupied_start__lt=datetime.combine(last + timedelta(days=1), time.min, zone),
        )
        .filter(Q(staff_calendar=resource) | Q(staff_calendar__isnull=True) if resource else Q())
        .exclude(pk=booking.pk if booking else None)
        .values_list("occupied_start", "occupied_end")
    )
    reservations.extend(
        listing.provider.external_busy_times.filter(
            end__gt=datetime.combine(first, time.min, zone),
            start__lt=datetime.combine(last + timedelta(days=1), time.min, zone),
        ).values_list("start", "end")
    )
    duration, before, after = (
        (booking.duration_minutes, booking.buffer_before, booking.buffer_after)
        if booking
        else (listing.duration_minutes, listing.buffer_before, listing.buffer_after)
    )
    starts = set()
    for offset in range((last - first).days + 1):
        day = first + timedelta(days=offset)
        for opening, closing in windows.get(day.isoformat(), windows.get(str(day.weekday()), [])):
            midnight = datetime.combine(day, time.min)

            def instants(minute, base=midnight):
                local = base + timedelta(minutes=minute)
                for fold in (0, 1):
                    utc = local.replace(tzinfo=zone, fold=fold).astimezone(UTC)
                    if utc.astimezone(zone).replace(tzinfo=None) == local:
                        yield utc

            def fits(instant, base=midnight, begin=opening, end=closing):
                local = instant.astimezone(zone).replace(tzinfo=None)
                return begin * 60 <= (local - base).total_seconds() < end * 60

            for minute in range((opening + 14) // 15 * 15, closing, 15):
                for start in instants(minute):
                    existing = booking and start in (booking.start, booking.proposed_start)
                    earliest = now if existing else now + timedelta(minutes=listing.notice_minutes)
                    if not earliest < start <= now + timedelta(days=listing.horizon_days):
                        continue
                    _, left, right = occupied_interval(start, duration, before, after)
                    last_instant = right - timedelta(microseconds=1)
                    if not fits(left) or not fits(last_instant):
                        continue
                    if (
                        left.astimezone(zone).utcoffset()
                        != last_instant.astimezone(zone).utcoffset()
                    ):
                        minutes = int((right - left).total_seconds() // 60)
                        if not all(fits(left + timedelta(minutes=step)) for step in range(minutes)):
                            continue
                    if not any(left < stop and right > begin for begin, stop in reservations):
                        starts.add(start)
    return sorted(starts)
