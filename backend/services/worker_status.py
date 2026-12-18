from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from .models import BookingNotification, WorkerHeartbeat

WORKER = "service_jobs"
WORKER_STATES = ("ok", "stale", "failing", "missing")


def worker_status():
    """Background worker health for staff and the health check.

    ``state`` is ``ok``, ``stale`` (no run within ``SERVICE_WORKER_STALE_MINUTES``),
    ``failing`` (the last run raised) or ``missing`` (never ran).
    """
    beat = WorkerHeartbeat.objects.filter(name=WORKER).first()
    notifications = BookingNotification.objects
    queued = notifications.filter(
        status__in=(BookingNotification.Status.QUEUED, BookingNotification.Status.RETRYING)
    ).count()
    failed = notifications.filter(status=BookingNotification.Status.FAILED).count()
    if beat is None:
        return {
            "state": "missing",
            "last_run_at": None,
            "last_success_at": None,
            "last_error": "",
            "queued_notifications": queued,
            "failed_notifications": failed,
        }
    stale_after = timedelta(minutes=settings.SERVICE_WORKER_STALE_MINUTES)
    if timezone.now() - beat.last_run_at > stale_after:
        state = "stale"
    elif beat.last_error:
        state = "failing"
    else:
        state = "ok"
    return {
        "state": state,
        "last_run_at": beat.last_run_at,
        "last_success_at": beat.last_success_at,
        "last_error": beat.last_error,
        "queued_notifications": queued,
        "failed_notifications": failed,
    }
