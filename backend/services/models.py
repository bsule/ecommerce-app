from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models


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
    buffer_before = models.PositiveSmallIntegerField(default=0)
    buffer_after = models.PositiveSmallIntegerField(default=0)
    notice_minutes = models.PositiveSmallIntegerField(default=120)
    horizon_days = models.PositiveSmallIntegerField(default=60)

    def __str__(self):
        return self.title


class ProviderMembership(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["provider", "user"], name="services_unique_membership"),
        ]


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
    price_cents = models.PositiveIntegerField()
    notes = models.TextField(blank=True)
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


class BookingEvent(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True)
    action = models.CharField(max_length=30)
    reason = models.CharField(max_length=30, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]


class BookingNotification(models.Model):
    event = models.ForeignKey(BookingEvent, on_delete=models.CASCADE)
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt = models.DateTimeField(db_index=True)
    sent_at = models.DateTimeField(null=True, blank=True)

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
