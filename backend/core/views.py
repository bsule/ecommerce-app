from django.db import DatabaseError, connection
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from services.worker_status import WORKER_STATES


class HealthSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=["ok", "unavailable"])
    worker = serializers.ChoiceField(
        choices=WORKER_STATES,
        required=False,
        help_text="Marketplace background worker. Reported, but does not fail the check.",
    )


@extend_schema(responses={200: HealthSerializer, 503: HealthSerializer})
@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        return Response({"status": "unavailable"}, status=503)
    from services.worker_status import worker_status

    try:
        worker = worker_status()["state"]
    except DatabaseError:
        return Response({"status": "unavailable"}, status=503)
    return Response({"status": "ok", "worker": worker})
