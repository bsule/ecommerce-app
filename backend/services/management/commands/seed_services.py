from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from services.models import CalendarDay, Coverage, Listing, Provider, ProviderMembership


class Command(BaseCommand):
    help = "Create the fictional local services pilot catalog."

    def add_arguments(self, parser):
        parser.add_argument(
            "--provider-user", help="Grant an existing local account access to Spoke House."
        )

    @transaction.atomic
    def handle(self, *args, **options):
        for slug, name, neighborhood, title, description, scope, cents, minutes in (
            (
                "spoke-house",
                "Spoke House",
                "Mission District",
                "Bike wash & drivetrain clean",
                "A hand wash and a fresh drivetrain for your everyday ride.",
                "Frame and wheel wash\nDrivetrain degrease\nChain lubrication",
                4500,
                60,
            ),
            (
                "still-wheel",
                "Still Wheel Workshop",
                "SoMa",
                "Full bike detail",
                "A deeper clean for a bike that has seen a few wet rides.",
                "Frame and wheel wash\nDrivetrain deep clean\nDetail around hubs and brakes",
                7500,
                90,
            ),
            (
                "corner-cycle",
                "Corner Cycle",
                "Potrero Hill",
                "Quick bike wash",
                "A quick wash to get road dust and grime off your ride.",
                "Frame wash\nWheel rinse\nHand dry",
                3000,
                30,
            ),
        ):
            provider, _ = Provider.objects.get_or_create(
                slug=slug, defaults={"name": name, "neighborhood": neighborhood, "approved": True}
            )
            for weekday in range(7):
                CalendarDay.objects.get_or_create(
                    provider=provider, key=str(weekday), defaults={"windows": [[540, 1020]]}
                )
            for zip_code in ("94103", "94110"):
                Coverage.objects.get_or_create(provider=provider, zip_code=zip_code)
            Listing.objects.get_or_create(
                slug=f"{provider.slug}-cleaning",
                defaults={
                    "provider": provider,
                    "title": title,
                    "description": description,
                    "scope": scope,
                    "price_cents": cents,
                    "duration_minutes": minutes,
                    "category": "Bike cleaning",
                    "published": True,
                },
            )
        if username := options.get("provider_user"):
            user = get_user_model().objects.filter(username=username).first()
            if not user:
                raise CommandError("No user with that username exists.")
            ProviderMembership.objects.get_or_create(
                provider=Provider.objects.get(slug="spoke-house"), user=user
            )
        self.stdout.write(self.style.SUCCESS("Service pilot catalog loaded."))
