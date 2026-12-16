from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict
from .models import ApplicationEvent, ProviderApplication

SNAPSHOT_FIELDS = (
    "name",
    "neighborhood",
    "contact_email",
    "category",
    "categories",
    "operating_mode",
    "zip_codes",
)


class ApplicationDetails(serializers.ModelSerializer):
    zip_codes = serializers.ListField(
        child=serializers.RegexField(r"^[0-9]{5}$"), min_length=1, max_length=30
    )
    categories = serializers.ListField(
        child=serializers.CharField(max_length=60), max_length=10, required=False
    )
    submit = serializers.BooleanField(
        default=True,
        write_only=True,
        help_text="False saves a draft without sending it to staff.",
    )
    status = serializers.CharField(read_only=True)
    reason = serializers.CharField(read_only=True)
    revision = serializers.IntegerField(read_only=True)

    class Meta:
        model = ProviderApplication
        fields = (*SNAPSHOT_FIELDS, "submit", "status", "reason", "revision")

    def validate_zip_codes(self, values):
        return sorted(set(values))

    def validate(self, attrs):
        primary = attrs.get("category", getattr(self.instance, "category", ""))
        others = attrs.get("categories", getattr(self.instance, "categories", []))
        attrs["categories"] = [name for name in dict.fromkeys([primary, *others]) if name]
        return attrs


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
        editable = (ProviderApplication.Status.DRAFT, ProviderApplication.Status.RETURNED)
        if application and application.status not in editable:
            raise Conflict("This application is no longer editable.")
        submit = request.data.get("submit", True) not in (False, "false")
        serializer = ApplicationDetails(application, data=request.data, partial=not submit)
        serializer.is_valid(raise_exception=True)
        serializer.validated_data.pop("submit", None)
        if not submit:
            status = application.status if application else ProviderApplication.Status.DRAFT
            application = serializer.save(applicant=request.user, status=status)
            return Response(ApplicationDetails(application).data)
        application = serializer.save(
            applicant=request.user,
            status=ProviderApplication.Status.SUBMITTED,
            reason="",
            revision=(application.revision if application else 0) + 1,
        )
        ApplicationEvent.objects.create(
            application=application,
            actor=request.user,
            status=application.status,
            revision=application.revision,
            snapshot={field: getattr(application, field) for field in SNAPSHOT_FIELDS},
        )
        return Response(ApplicationDetails(application).data)
