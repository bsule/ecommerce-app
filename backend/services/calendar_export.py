from datetime import UTC

from django.http import HttpResponse
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from .booking_views import provider_for
from .models import Booking


def calendar_timestamp(value):
    return value.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


class CalendarExportView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, "text/calendar"): str})
    def get(self, request, slug):
        provider = provider_for(request.user, slug)
        appointments = Booking.objects.filter(
            provider=provider,
            status=Booking.Status.CONFIRMED,
        ).order_by("start")
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Localstead//Appointments//EN"]
        for appointment in appointments:
            lines += [
                "BEGIN:VEVENT",
                f"UID:localstead-booking-{appointment.pk}@localstead.local",
                f"DTSTAMP:{calendar_timestamp(appointment.deadline)}",
                f"DTSTART:{calendar_timestamp(appointment.occupied_start)}",
                f"DTEND:{calendar_timestamp(appointment.occupied_end)}",
                "SUMMARY:Localstead appointment",
                "CLASS:PRIVATE",
                "END:VEVENT",
            ]
        lines.append("END:VCALENDAR")
        response = HttpResponse(
            "\r\n".join(lines) + "\r\n", content_type="text/calendar; charset=utf-8"
        )
        response["Cache-Control"] = "private, no-store"
        response["Content-Disposition"] = 'attachment; filename="localstead-appointments.ics"'
        return response
