from datetime import date

from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import (
    CalendarWindow,
    CalendarWrite,
    Conflict,
    affected_appointments,
    provider_for,
)
from .models import Booking, ProviderMembership, StaffCalendar


class StaffCalendarDetails(serializers.Serializer):
    enabled = serializers.BooleanField()
    windows = serializers.DictField(child=serializers.ListField(child=CalendarWindow()))


class TeamMember(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    id = serializers.IntegerField(read_only=True)
    calendar = StaffCalendarDetails(read_only=True, allow_null=True)
    calendar_version = serializers.IntegerField(source="provider.calendar_version", read_only=True)

    class Meta:
        model = ProviderMembership
        fields = ("id", "username", "role", "calendar", "calendar_version")


class TeamChange(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    role = serializers.ChoiceField(choices=("manager", "scheduler"))


class TeamView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=TeamMember(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug, roles=("owner",))
        return Response(
            TeamMember(
                provider.memberships.select_related("user", "calendar", "provider").order_by("pk"),
                many=True,
            ).data
        )

    @extend_schema(request=TeamChange, responses=TeamMember)
    @transaction.atomic
    def put(self, request, slug):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        form = TeamChange(data=request.data)
        form.is_valid(raise_exception=True)
        user = get_object_or_404(
            get_user_model(), username=form.validated_data["username"], is_active=True
        )
        if provider.memberships.filter(user=user, role=ProviderMembership.Role.OWNER).exists():
            raise Conflict("The owner role cannot be changed here.")
        member, _ = provider.memberships.update_or_create(
            user=user,
            defaults={"role": form.validated_data["role"]},
        )
        return Response(TeamMember(member).data)


class RemoveTeamMemberView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "keep_appointments",
                bool,
                description="Move this person's upcoming appointments to the shared "
                "workshop calendar instead of refusing the removal.",
            )
        ],
        responses={204: None},
    )
    @transaction.atomic
    def delete(self, request, slug, pk):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        member = get_object_or_404(
            provider.memberships.exclude(role=ProviderMembership.Role.OWNER), pk=pk
        )
        calendar = StaffCalendar.objects.filter(membership=member).first()
        upcoming = (
            Booking.objects.filter(
                staff_calendar=calendar,
                status__in=(Booking.Status.CONFIRMED, Booking.Status.REQUESTED),
                start__gt=timezone.now(),
            )
            if calendar
            else Booking.objects.none()
        )
        if upcoming.exists():
            if request.query_params.get("keep_appointments") != "true":
                raise Conflict(
                    f"{upcoming.count()} upcoming appointment(s) are assigned to this person. "
                    "Remove them anyway to move those appointments to the shared workshop "
                    "calendar.",
                    "affects_appointments",
                    {"bookings": list(upcoming.values_list("pk", flat=True))},
                )
            # Unassigned confirmed appointments block every staff calendar, so the
            # workshop stays protected until someone else is assigned.
            upcoming.update(staff_calendar=None)
        # Their past actions stay in appointment history; the user account is untouched.
        member.delete()
        provider.calendar_version += 1
        provider.save(update_fields=["calendar_version"])
        return Response(status=204)


class StaffCalendarWrite(CalendarWrite):
    enabled = serializers.BooleanField()


class StaffCalendarView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=StaffCalendarWrite, responses=StaffCalendarDetails)
    @transaction.atomic
    def put(self, request, slug, pk):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        member = get_object_or_404(provider.memberships, pk=pk)
        form = StaffCalendarWrite(data=request.data)
        form.is_valid(raise_exception=True)
        values = form.validated_data
        if values["version"] != provider.calendar_version:
            raise Conflict()
        calendar, _ = StaffCalendar.objects.get_or_create(provider=provider, membership=member)
        if values["inherit"]:
            # Inheriting falls back to the workshop hours for that day.
            keys = [values["key"]]
            if len(values["key"]) == 10:
                keys.append(str(date.fromisoformat(values["key"]).weekday()))
            days = {day.key: day.windows for day in provider.calendar_days.filter(key__in=keys)}
            new_windows = next((days[key] for key in keys if key in days), [])
        else:
            new_windows = values["windows"]
        affected = affected_appointments(provider, values["key"], new_windows, calendar)
        if not values["enabled"]:
            affected = list(
                Booking.objects.filter(
                    staff_calendar=calendar,
                    status=Booking.Status.CONFIRMED,
                    start__gt=timezone.now(),
                ).values_list("pk", flat=True)
            )
        if affected and not values["keep_affected"]:
            raise Conflict(
                f"{len(affected)} confirmed appointment(s) assigned to this person fall outside "
                "these hours. Save anyway to keep them booked.",
                "affects_appointments",
                {"bookings": affected},
            )
        calendar.enabled = values["enabled"]
        if values["inherit"]:
            calendar.windows.pop(values["key"], None)
        else:
            calendar.windows[values["key"]] = values["windows"]
        calendar.save()
        provider.calendar_version += 1
        provider.save(update_fields=["calendar_version"])
        return Response(StaffCalendarDetails(calendar).data)
