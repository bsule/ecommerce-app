from django import forms
from django.contrib import admin
from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.utils import timezone

from .models import (
    ApplicationEvent,
    Booking,
    BookingEvent,
    BookingIssue,
    CalendarDay,
    Coverage,
    Listing,
    ListingReport,
    ProcessorEvent,
    ProcessorRefund,
    Provider,
    ProviderApplication,
    ProviderMembership,
    ServicePayment,
    ServicePaymentEvent,
    ServiceReview,
    ServiceReviewReport,
)
from .onboarding import review_application

admin.site.register([Provider, Coverage, Listing, CalendarDay, ProviderMembership])


class ApplicationReviewForm(forms.ModelForm):
    decision = forms.ChoiceField(
        required=False,
        choices=[
            ("", "No change"),
            ("approved", "Approve"),
            ("returned", "Return for edits"),
            ("rejected", "Reject"),
        ],
    )
    review_reason = forms.CharField(required=False, widget=forms.Textarea)

    def clean(self):
        data = super().clean()
        decision = data.get("decision")
        if decision and self.instance.status != ProviderApplication.Status.SUBMITTED:
            raise ValidationError("Only submitted applications can be reviewed.")
        if decision in ("returned", "rejected") and not data.get("review_reason"):
            self.add_error("review_reason", "Explain the decision to the applicant.")
        return data


class ApplicationEventInline(admin.TabularInline):
    model = ApplicationEvent
    readonly_fields = ("revision", "actor", "status", "reason", "snapshot", "created_at")
    fields = readonly_fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ProviderApplication)
class ApplicationAdmin(admin.ModelAdmin):
    form = ApplicationReviewForm
    fields = (
        "applicant",
        "name",
        "neighborhood",
        "contact_email",
        "category",
        "categories",
        "operating_mode",
        "zip_codes",
        "status",
        "revision",
        "reason",
        "provider",
        "decision",
        "review_reason",
    )
    readonly_fields = fields[:-2]
    list_display = ("name", "applicant", "status", "updated_at")
    list_filter = ("status",)
    inlines = [ApplicationEventInline]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        if decision := form.cleaned_data["decision"]:
            review_application(obj.pk, request.user, decision, form.cleaned_data["review_reason"])
            obj.refresh_from_db()


class ReviewModerationForm(forms.ModelForm):
    def clean(self):
        data = super().clean()
        if "hidden" in self.changed_data and not data.get("moderation_reason", "").strip():
            self.add_error(
                "moderation_reason", "Explain why the review is being hidden or restored."
            )
        return data


@admin.register(ServiceReview)
class ServiceReviewAdmin(admin.ModelAdmin):
    fields = (
        "booking",
        "rating",
        "comment",
        "removed",
        "hidden",
        "moderation_reason",
        "updated_at",
    )
    readonly_fields = ("booking", "rating", "comment", "removed", "updated_at")
    list_display = ("booking", "rating", "hidden", "removed")
    form = ReviewModerationForm

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if "hidden" in form.changed_data:
            LogEntry.objects.create(
                user=request.user,
                content_type=ContentType.objects.get_for_model(obj),
                object_id=str(obj.pk),
                object_repr=str(obj),
                action_flag=CHANGE,
                change_message=f"Review {'hidden' if obj.hidden else 'restored'}: {obj.moderation_reason}",
            )


class ReviewReportResolutionForm(forms.ModelForm):
    def clean_resolution(self):
        resolution = self.cleaned_data["resolution"]
        if self.instance.resolved_at and "resolution" in self.changed_data:
            raise ValidationError("The resolution is already recorded.")
        return resolution


@admin.register(ServiceReviewReport)
class ServiceReviewReportAdmin(admin.ModelAdmin):
    list_display = ("review", "reporter", "created_at", "resolved_at")
    list_filter = ("resolved_at",)
    readonly_fields = ("review", "reporter", "reason", "created_at", "resolved_at", "resolved_by")
    form = ReviewReportResolutionForm

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        if obj.resolution and not obj.resolved_at:
            obj.resolved_at = timezone.now()
            obj.resolved_by = request.user
        super().save_model(request, obj, form, change)


class ReadOnlyAudit(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Booking)
class BookingAuditAdmin(ReadOnlyAudit):
    # Customer notes, addresses and private instructions stay out of the admin.
    # Staff work from the marketplace staff page, which never shows them.
    exclude = ("notes", "service_address", "instructions", "request_key")
    list_display = ("pk", "title", "provider", "status", "start")
    list_filter = ("status",)
    search_fields = ("=id", "provider__name", "customer__username")


@admin.register(ListingReport, BookingIssue, ProcessorRefund, ProcessorEvent)
class OperationsAuditAdmin(ReadOnlyAudit):
    pass


@admin.register(BookingEvent, ServicePayment, ServicePaymentEvent)
class AppointmentAuditAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
