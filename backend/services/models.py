from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.utils import timezone


class Provider(models.Model):
    name = models.CharField(max_length=100)
    slug = models.SlugField(unique=True)
    neighborhood = models.CharField(max_length=100)
    approved = models.BooleanField(default=False)
    timezone = models.CharField(max_length=64, default="America/Los_Angeles")
    calendar_version = models.PositiveIntegerField(default=1)

    def __str__(self):
        return self.name


class Coverage(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="coverage")
    zip_code = models.CharField(
        max_length=5, validators=[RegexValidator(r"^[0-9]{5}$")], db_index=True
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "zip_code"], name="services_unique_provider_zip"
            ),
        ]


class Listing(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.PROTECT, related_name="listings")
    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=60, db_index=True)
    description = models.TextField()
    scope = models.TextField(help_text="One inclusion per line.")
    price_cents = models.PositiveIntegerField()
    duration_minutes = models.PositiveSmallIntegerField()
    published = models.BooleanField(default=False)
    offers_in_home = models.BooleanField(default=False)
    exclusions = models.TextField(blank=True, help_text="One exclusion per line.")
    dropoff_instructions = models.TextField(
        blank=True, help_text="Shared with the customer once a drop-off is confirmed."
    )
    arrival_instructions = models.TextField(
        blank=True, help_text="Shared with the customer once an in-home visit is confirmed."
    )
    cancellation_hours = models.PositiveSmallIntegerField(default=12)
    in_home_cancellation_hours = models.PositiveSmallIntegerField(default=24)
    travel_minutes = models.PositiveSmallIntegerField(
        default=15, help_text="Reserved before and after each in-home visit for travel."
    )
    version = models.PositiveIntegerField(default=1)
    buffer_before = models.PositiveSmallIntegerField(default=0)
    buffer_after = models.PositiveSmallIntegerField(default=0)
    notice_minutes = models.PositiveSmallIntegerField(default=120)
    horizon_days = models.PositiveSmallIntegerField(default=60)

    def __str__(self):
        return self.title


class ProviderMembership(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner"
        MANAGER = "manager"
        SCHEDULER = "scheduler"

    # Owners manage the team and payouts. Managers edit listings and see payments.
    # Schedulers keep calendars and handle appointments only.
    LISTING_ROLES = (Role.OWNER, Role.MANAGER)
    FINANCE_ROLES = (Role.OWNER, Role.MANAGER)
    CALENDAR_ROLES = (Role.OWNER, Role.MANAGER, Role.SCHEDULER)

    role = models.CharField(max_length=12, choices=Role.choices, default=Role.MANAGER)
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["provider", "user"], name="services_unique_membership"),
        ]


class StaffCalendar(models.Model):
    membership = models.OneToOneField(
        ProviderMembership, on_delete=models.SET_NULL, null=True, related_name="calendar"
    )
    provider = models.ForeignKey(Provider, on_delete=models.PROTECT, related_name="staff_calendars")
    enabled = models.BooleanField(default=True)
    windows = models.JSONField(default=dict)


class CalendarDay(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="calendar_days")
    key = models.CharField(max_length=10)
    windows = models.JSONField(default=list)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "key"], name="services_unique_calendar_day"
            ),
        ]


class Booking(models.Model):
    class Status(models.TextChoices):
        REQUESTED = "requested"
        CONFIRMED = "confirmed"
        DECLINED = "declined"
        CANCELLED = "cancelled"
        COMPLETED = "completed"
        EXPIRED = "expired"

    provider = models.ForeignKey(Provider, on_delete=models.PROTECT)
    staff_calendar = models.ForeignKey(
        StaffCalendar, null=True, blank=True, on_delete=models.PROTECT
    )
    listing = models.ForeignKey(Listing, on_delete=models.PROTECT)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    start = models.DateTimeField()
    requested_start = models.DateTimeField()
    end = models.DateTimeField()
    occupied_start = models.DateTimeField()
    occupied_end = models.DateTimeField()
    deadline = models.DateTimeField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.REQUESTED)
    title = models.CharField(max_length=120)
    scope = models.TextField()
    exclusions = models.TextField(blank=True)
    instructions = models.TextField(blank=True)
    cancellation_hours = models.PositiveSmallIntegerField(default=12)
    price_cents = models.PositiveIntegerField()
    notes = models.TextField(blank=True)
    service_address = models.CharField(max_length=240, blank=True)
    request_key = models.UUIDField()
    duration_minutes = models.PositiveSmallIntegerField()
    buffer_before = models.PositiveSmallIntegerField()
    buffer_after = models.PositiveSmallIntegerField()
    version = models.PositiveIntegerField(default=1)
    proposed_start = models.DateTimeField(null=True, blank=True)
    proposed_deadline = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "request_key"], name="services_unique_booking_request"
            ),
        ]
        indexes = [models.Index(fields=["provider", "status", "start"])]
        permissions = [
            ("view_marketplace_operations", "Can view marketplace staff queues"),
            ("manage_marketplace_operations", "Can act on marketplace staff queues"),
        ]


class BookingEvent(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True)
    action = models.CharField(max_length=30)
    reason = models.CharField(max_length=30, blank=True)
    note = models.CharField(
        max_length=400, blank=True, help_text="Staff audit reason. Never copy customer notes here."
    )
    version = models.PositiveIntegerField(null=True, blank=True)
    key = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["actor", "key"],
                condition=models.Q(key__isnull=False),
                name="services_unique_actor_action_key",
            ),
        ]


class BookingNotification(models.Model):
    class Status(models.TextChoices):
        QUEUED = "queued"
        RETRYING = "retrying"
        SENT = "sent"
        SKIPPED = "skipped"
        FAILED = "failed"

    MAX_ATTEMPTS = 8

    event = models.ForeignKey(BookingEvent, on_delete=models.CASCADE)
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt = models.DateTimeField(db_index=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED)
    last_error = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["event", "recipient"], name="services_unique_event_recipient"
            ),
        ]


class DiscoveryMetrics(models.Model):
    day = models.DateField(unique=True)
    searches = models.PositiveIntegerField(default=0)
    available_searches = models.PositiveIntegerField(default=0)


class ProviderApplication(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft"
        SUBMITTED = "submitted"
        RETURNED = "returned"
        APPROVED = "approved"
        REJECTED = "rejected"

    applicant = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    provider = models.OneToOneField(Provider, null=True, blank=True, on_delete=models.PROTECT)
    name = models.CharField(max_length=100)
    neighborhood = models.CharField(max_length=100)
    contact_email = models.EmailField()
    category = models.CharField(max_length=60, help_text="Primary category.")
    categories = models.JSONField(default=list, help_text="Every category the workshop offers.")

    class OperatingMode(models.TextChoices):
        DROP_OFF = "drop_off"
        IN_HOME = "in_home"
        BOTH = "both"

    operating_mode = models.CharField(
        max_length=10, choices=OperatingMode.choices, default=OperatingMode.DROP_OFF
    )
    zip_codes = models.JSONField(default=list)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SUBMITTED)
    revision = models.PositiveIntegerField(default=0)
    reason = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class ApplicationEvent(models.Model):
    application = models.ForeignKey(ProviderApplication, on_delete=models.PROTECT)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    status = models.CharField(max_length=10, choices=ProviderApplication.Status.choices)
    reason = models.TextField(blank=True)
    revision = models.PositiveIntegerField(default=0)
    snapshot = models.JSONField(
        default=dict, blank=True, help_text="The application as submitted in this revision."
    )
    created_at = models.DateTimeField(auto_now_add=True)


class ServiceReview(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="review")
    rating = models.PositiveSmallIntegerField()
    comment = models.TextField(blank=True, max_length=1500)
    removed = models.BooleanField(default=False)
    hidden = models.BooleanField(default=False)
    moderation_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rating__gte=1, rating__lte=5),
                name="services_review_rating_range",
            )
        ]


class ServiceJob(models.Model):
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    zip_code = models.CharField(max_length=5)
    category = models.CharField(max_length=60)
    scope = models.TextField(max_length=2000)
    service_address = models.CharField(max_length=240, blank=True)
    expires_at = models.DateTimeField()
    closed = models.BooleanField(default=False)
    booking = models.OneToOneField(Booking, null=True, blank=True, on_delete=models.PROTECT)
    accepted_offer = models.ForeignKey(
        "ServiceOffer", null=True, blank=True, on_delete=models.PROTECT
    )


class ServiceOffer(models.Model):
    job = models.ForeignKey(ServiceJob, on_delete=models.PROTECT, related_name="offers")
    listing = models.ForeignKey(Listing, on_delete=models.PROTECT)
    price_cents = models.PositiveIntegerField()
    scope = models.TextField(max_length=2000)
    start = models.DateTimeField()
    expires_at = models.DateTimeField()
    withdrawn = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["job", "listing"], name="services_job_listing_offer"),
        ]


class ServicePayment(models.Model):
    class PayoutStatus(models.TextChoices):
        NONE = "none"
        PENDING = "pending"
        PAID = "paid"
        FAILED = "failed"
        REVERSED = "reversed"

    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="payment")
    captured_cents = models.PositiveIntegerField()
    platform_fee_cents = models.PositiveIntegerField(
        default=0, help_text="Localstead's fee, kept when the provider is paid out."
    )
    payout_status = models.CharField(
        max_length=10, choices=PayoutStatus.choices, default=PayoutStatus.NONE
    )
    payout_failure = models.CharField(max_length=400, blank=True)
    charge_failure = models.CharField(
        max_length=200, blank=True, help_text="Why the last checkout attempt did not complete."
    )
    stripe_session_id = models.CharField(max_length=200, unique=True, null=True, blank=True)
    stripe_intent_id = models.CharField(max_length=200, unique=True, null=True, blank=True)
    stripe_transfer_pending_cents = models.PositiveIntegerField(default=0)
    stripe_transfer_id = models.CharField(max_length=200, unique=True, null=True, blank=True)
    checkout_attempt = models.PositiveIntegerField(default=1)
    refunded_cents = models.PositiveIntegerField(default=0)
    paid_out_cents = models.PositiveIntegerField(default=0)


class ServicePaymentEvent(models.Model):
    payment = models.ForeignKey(
        ServicePayment, on_delete=models.PROTECT, related_name="transactions"
    )
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    key = models.UUIDField(unique=True)
    action = models.CharField(max_length=12)
    amount_cents = models.PositiveIntegerField()
    note = models.CharField(max_length=400, blank=True, help_text="Staff reason for overrides.")
    created_at = models.DateTimeField(auto_now_add=True)


class ServiceReviewReport(models.Model):
    review = models.ForeignKey(ServiceReview, on_delete=models.PROTECT)
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reason = models.CharField(max_length=400)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
    )
    resolution = models.CharField(max_length=400, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["review", "reporter"], name="services_unique_review_report"
            ),
        ]


class ExternalBusyTime(models.Model):
    provider = models.ForeignKey(
        Provider, on_delete=models.CASCADE, related_name="external_busy_times"
    )
    source = models.CharField(max_length=16, default="upload")
    start = models.DateTimeField()
    end = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["provider", "start", "end"])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(end__gt=models.F("start")), name="services_busy_time_positive"
            ),
        ]


class ProcessorRefund(models.Model):
    payment = models.ForeignKey(
        ServicePayment, on_delete=models.PROTECT, related_name="processor_refunds"
    )
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    amount_cents = models.PositiveIntegerField()
    key = models.UUIDField(unique=True)
    stripe_id = models.CharField(max_length=200, unique=True, null=True, blank=True)
    status = models.CharField(max_length=20, default="starting")
    reason = models.CharField(max_length=400, blank=True)
    created_at = models.DateTimeField(default=timezone.now)


class ProviderProcessorAccount(models.Model):
    provider = models.OneToOneField(
        Provider, on_delete=models.PROTECT, related_name="processor_account"
    )
    stripe_id = models.CharField(max_length=200, unique=True)


class ListingReport(models.Model):
    """A customer or provider flags a public listing for staff review."""

    listing = models.ForeignKey(Listing, on_delete=models.PROTECT, related_name="reports")
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reason = models.CharField(max_length=400)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    resolution = models.CharField(max_length=400, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["listing", "reporter"],
                condition=models.Q(resolved_at__isnull=True),
                name="services_one_open_listing_report",
            ),
        ]


class BookingIssue(models.Model):
    """A problem a customer or provider raises about an appointment. Staff resolve it."""

    class Kind(models.TextChoices):
        NO_SHOW = "no_show"
        QUALITY = "quality"
        PAYMENT = "payment"
        WRONG_STATUS = "wrong_status"
        OTHER = "other"

    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="issues")
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    kind = models.CharField(max_length=14, choices=Kind.choices)
    description = models.CharField(max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    resolution = models.CharField(max_length=400, blank=True)

    class Meta:
        indexes = [models.Index(fields=["resolved_at", "created_at"])]


class ProcessorEvent(models.Model):
    """Stripe webhook events already handled, so redelivered events are ignored."""

    stripe_id = models.CharField(max_length=200, unique=True)
    type = models.CharField(max_length=80)
    received_at = models.DateTimeField(auto_now_add=True)


class NotificationPreference(models.Model):
    """How a person wants appointment updates. In-app history is always kept."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="service_notifications"
    )
    email_updates = models.BooleanField(default=True)


class WorkerHeartbeat(models.Model):
    """Last run of a background job, shown to staff and the health check."""

    name = models.CharField(max_length=40, unique=True)
    last_run_at = models.DateTimeField()
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=200, blank=True)
    details = models.JSONField(default=dict, blank=True)


class CalendarSyncStatus(models.Model):
    """Outcome of the last external calendar refresh for a provider."""

    provider = models.OneToOneField(
        Provider, on_delete=models.CASCADE, related_name="calendar_sync"
    )
    source = models.CharField(max_length=16)
    last_attempt_at = models.DateTimeField()
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=200, blank=True)
    busy_count = models.PositiveIntegerField(default=0)
    conflicts = models.JSONField(default=list, blank=True)
