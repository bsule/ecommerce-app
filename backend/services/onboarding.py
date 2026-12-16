from django.core.exceptions import ValidationError
from django.db import transaction

from .models import ApplicationEvent, Coverage, Provider, ProviderApplication, ProviderMembership


@transaction.atomic
def review_application(application_id, actor, status, reason):
    application = ProviderApplication.objects.select_for_update().get(pk=application_id)
    if application.status != ProviderApplication.Status.SUBMITTED:
        raise ValidationError("Only submitted applications can be reviewed.")
    if status not in (
        ProviderApplication.Status.APPROVED,
        ProviderApplication.Status.RETURNED,
        ProviderApplication.Status.REJECTED,
    ):
        raise ValidationError("Choose a review decision.")
    if status != ProviderApplication.Status.APPROVED and not reason.strip():
        raise ValidationError("Explain the decision to the applicant.")
    if status == ProviderApplication.Status.APPROVED:
        provider = Provider.objects.create(
            name=application.name,
            slug=f"localstead-provider-{application.pk}",
            neighborhood=application.neighborhood,
            approved=True,
        )
        ProviderMembership.objects.create(
            provider=provider, user=application.applicant, role=ProviderMembership.Role.OWNER
        )
        Coverage.objects.bulk_create(
            [Coverage(provider=provider, zip_code=zip_code) for zip_code in application.zip_codes]
        )
        application.provider = provider
    application.status = status
    application.reason = reason
    application.save()
    ApplicationEvent.objects.create(
        application=application,
        actor=actor,
        status=status,
        reason=reason,
        revision=application.revision,
    )
