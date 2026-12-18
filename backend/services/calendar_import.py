from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

import recurring_ical_events
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from icalendar import Calendar
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict, provider_for
from .models import Booking, CalendarSyncStatus, ExternalBusyTime


class CalendarImportWrite(serializers.Serializer):
    calendar = serializers.CharField(max_length=131072, allow_blank=True)
    version = serializers.IntegerField(min_value=1)


class CalendarImportResult(serializers.Serializer):
    busy_count = serializers.IntegerField()
    conflicts = serializers.ListField(child=serializers.IntegerField())
    version = serializers.IntegerField()


def busy_intervals(content, zone, now):
    if not content:
        return []
    try:
        calendar = Calendar.from_ical(content)
        for event in calendar.walk("VEVENT"):
            rule = event.get("RRULE")
            if rule and str(rule.get("FREQ", [""])[0]).upper() not in (
                "DAILY",
                "WEEKLY",
                "MONTHLY",
                "YEARLY",
            ):
                raise ValueError("Unsupported recurrence frequency")
        limit = now + timedelta(days=61)
        events = recurring_ical_events.of(calendar).between(now, limit)
        if len(events) > 2000:
            raise ValueError("Too many events")

        def as_utc(value):
            if not isinstance(value, datetime):
                value = datetime.combine(value, time.min)
            return (value if value.tzinfo else value.replace(tzinfo=zone)).astimezone(UTC)

        intervals = set()
        for event in events:
            if (
                str(event.get("TRANSP", "")).upper() == "TRANSPARENT"
                or str(event.get("STATUS", "")).upper() == "CANCELLED"
            ):
                continue
            start, end = as_utc(event.decoded("DTSTART")), as_utc(event.decoded("DTEND"))
            if start < end and end > now and start < limit:
                intervals.add((start, end))
        return sorted(intervals)
    except (ValueError, TypeError, KeyError, OverflowError) as error:
        raise ValidationError(
            {"calendar": "Upload a supported iCalendar file with valid event times."}
        ) from error


def replace_busy_times(provider, ranges, now, *, source):
    existing = set(provider.external_busy_times.filter(source=source).values_list("start", "end"))
    appointments = Booking.objects.filter(
        provider=provider,
        status=Booking.Status.CONFIRMED,
        occupied_end__gt=now,
        occupied_start__lt=now + timedelta(days=61),
    ).values_list("pk", "occupied_start", "occupied_end")
    conflicts = [
        pk
        for pk, start, end in appointments
        if any(start < busy_end and end > busy_start for busy_start, busy_end in ranges)
    ]
    if existing == set(ranges):
        return conflicts
    provider.external_busy_times.filter(source=source).delete()
    ExternalBusyTime.objects.bulk_create(
        [
            ExternalBusyTime(provider=provider, source=source, start=start, end=end)
            for start, end in ranges
        ]
    )
    provider.calendar_version += 1
    provider.save(update_fields=["calendar_version"])
    return conflicts


def record_sync(provider, source, *, busy_count=0, conflicts=(), error=""):
    """Remember the latest refresh so providers and staff can see failures."""
    now = timezone.now()
    CalendarSyncStatus.objects.update_or_create(
        provider=provider,
        defaults={
            "source": source,
            "last_attempt_at": now,
            "last_error": error[:200],
            **(
                {}
                if error
                else {
                    "last_success_at": now,
                    "busy_count": busy_count,
                    "conflicts": list(conflicts),
                }
            ),
        },
    )


class CalendarSyncDetails(serializers.ModelSerializer):
    source = serializers.ChoiceField(choices=("upload", "feed"))
    last_success_at = serializers.DateTimeField(allow_null=True)
    last_error = serializers.CharField(allow_blank=True)
    busy_count = serializers.IntegerField()
    conflicts = serializers.ListField(child=serializers.IntegerField())

    class Meta:
        model = CalendarSyncStatus
        fields = (
            "source",
            "last_attempt_at",
            "last_success_at",
            "last_error",
            "busy_count",
            "conflicts",
        )


class CalendarImportView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: CalendarSyncDetails, 204: None})
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        status = CalendarSyncStatus.objects.filter(provider=provider).first()
        return Response(CalendarSyncDetails(status).data) if status else Response(status=204)

    @extend_schema(request=CalendarImportWrite, responses=CalendarImportResult)
    @transaction.atomic
    def put(self, request, slug):
        form = CalendarImportWrite(data=request.data)
        form.is_valid(raise_exception=True)
        provider = provider_for(request.user, slug, lock=True)
        if form.validated_data["version"] != provider.calendar_version:
            raise Conflict()
        now = timezone.now()
        ranges = busy_intervals(form.validated_data["calendar"], ZoneInfo(provider.timezone), now)
        conflicts = replace_busy_times(provider, ranges, now, source="upload")
        record_sync(provider, "upload", busy_count=len(ranges), conflicts=conflicts)
        return Response(
            CalendarImportResult(
                {
                    "busy_count": len(ranges),
                    "conflicts": conflicts,
                    "version": provider.calendar_version,
                }
            ).data
        )
