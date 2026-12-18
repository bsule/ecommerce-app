import logging
from pathlib import Path
from zoneinfo import ZoneInfo

from django.core.management import BaseCommand
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from services.calendar_import import busy_intervals, record_sync, replace_busy_times
from services.models import Provider

logger = logging.getLogger("services.calendar")


class Command(BaseCommand):
    help = "Refresh provider busy times from local files named <provider-slug>.ics."

    def add_arguments(self, parser):
        parser.add_argument("directory", type=Path)

    def handle(self, *args, **options):
        directory = options["directory"].resolve()
        for slug in Provider.objects.order_by("slug").values_list("slug", flat=True):
            path = directory / f"{slug}.ics"
            if not path.is_file() or path.resolve().parent != directory:
                continue
            try:
                with path.open("rb") as stream:
                    content = stream.read(131073)
                if len(content) > 131072 or not content.strip():
                    raise ValueError("File is empty or too large")
                self.sync_provider(slug, content.decode("utf-8-sig"))
            except (OSError, ValueError, ValidationError) as error:
                logger.warning("Calendar refresh failed for %s: %s", slug, type(error).__name__)
                record_sync(
                    Provider.objects.get(slug=slug),
                    "feed",
                    error="The calendar file could not be read. Previous busy times were kept.",
                )
                self.stderr.write(f"{slug}: calendar refresh failed; retained previous busy times.")

    @transaction.atomic
    def sync_provider(self, slug, content):
        provider = Provider.objects.select_for_update().get(slug=slug)
        now = timezone.now()
        ranges = busy_intervals(content, ZoneInfo(provider.timezone), now)
        conflicts = replace_busy_times(provider, ranges, now, source="feed")
        record_sync(provider, "feed", busy_count=len(ranges), conflicts=conflicts)
        if conflicts:
            self.stderr.write(
                f"{slug}: imported busy times overlap confirmed appointments {conflicts}."
            )
