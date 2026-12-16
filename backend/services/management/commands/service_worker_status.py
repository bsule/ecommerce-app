from django.core.management import BaseCommand, CommandError

from services.worker_status import worker_status


class Command(BaseCommand):
    help = "Show the marketplace worker heartbeat. Exits non-zero unless it is healthy."

    def handle(self, *args, **options):
        status = worker_status()
        for key, value in status.items():
            self.stdout.write(f"{key}: {value}")
        if status["state"] != "ok":
            raise CommandError(f"Marketplace worker is {status['state']}.")
