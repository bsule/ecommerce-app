from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import NotificationPreference


class NotificationSettings(serializers.Serializer):
    email_updates = serializers.BooleanField(
        help_text="Email appointment updates. Updates always stay in appointment history."
    )


class NotificationPreferenceView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "service_write"

    @extend_schema(responses=NotificationSettings)
    def get(self, request):
        preference = NotificationPreference.objects.filter(user=request.user).first()
        return Response({"email_updates": preference.email_updates if preference else True})

    @extend_schema(request=NotificationSettings, responses=NotificationSettings)
    def put(self, request):
        form = NotificationSettings(data=request.data)
        form.is_valid(raise_exception=True)
        NotificationPreference.objects.update_or_create(
            user=request.user, defaults=form.validated_data
        )
        return Response(form.validated_data)
