from django.utils import timezone

from .models import BookingEvent, BookingNotification


def record_event(*, booking, action, actor=None, reason="", note="", version=None, key=None):
    event = BookingEvent.objects.create(
        booking=booking,
        actor=actor,
        action=action,
        reason=reason,
        note=note,
        version=booking.version if version is None else version,
        key=key,
    )
    recipients = {
        booking.customer_id,
        *booking.provider.memberships.values_list("user_id", flat=True),
    }
    if actor:
        recipients.discard(actor.pk)
    BookingNotification.objects.bulk_create(
        [
            BookingNotification(event=event, recipient_id=user_id, next_attempt=timezone.now())
            for user_id in recipients
        ],
        ignore_conflicts=True,
    )
    return event
