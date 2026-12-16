from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import ApplicationEvent, ProviderApplication


class ApplicationDetails(serializers.ModelSerializer):
    zip_codes = serializers.ListField(
        child=serializers.RegexField(r"^[0-9]{5}$"), min_length=1, max_length=30
    )
    status = serializers.CharField(read_only=True)
    reason = serializers.CharField(read_only=True)

    class Meta:
        model = ProviderApplication
        fields = (
            "name",
            "neighborhood",
            "contact_email",
            "category",
            "zip_codes",
            "status",
            "reason",
        )

    def validate_zip_codes(self, values):
        return sorted(set(values))


class ApplicationView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: ApplicationDetails, 404: None})
    def get(self, request):
        application = ProviderApplication.objects.filter(applicant=request.user).first()
        if not application:
            return Response(status=404)
        return Response(ApplicationDetails(application).data)

    @extend_schema(request=ApplicationDetails, responses=ApplicationDetails)
    @transaction.atomic
    def put(self, request):
        type(request.user).objects.select_for_update().get(pk=request.user.pk)
        application = ProviderApplication.objects.filter(applicant=request.user).first()
        if application and application.status != ProviderApplication.Status.RETURNED:
            raise Conflict("This application is no longer editable.")
        serializer = ApplicationDetails(application, data=request.data)
        serializer.is_valid(raise_exception=True)
        application = serializer.save(
            applicant=request.user, status=ProviderApplication.Status.SUBMITTED, reason=""
        )
        ApplicationEvent.objects.create(
            application=application, actor=request.user, status=application.status
        )
        return Response(serializer.data)
