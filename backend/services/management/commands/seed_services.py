from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from services.models import CalendarDay, Coverage, Listing, Provider, ProviderMembership


class Command(BaseCommand):
    help = "Create the fictional local services pilot catalog."

    def add_arguments(self, parser):
        parser.add_argument(
            "--provider-user", help="Grant an existing local account access to Spoke House."
        )
        parser.add_argument(
            "--demo-accounts",
            action="store_true",
            help="Create one local account per marketplace role (DEBUG only).",
        )
        parser.add_argument(
            "--demo-password",
            default="Localstead-demo-2026!",
            help="Password for --demo-accounts. Local development only.",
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
        if options.get("demo_accounts"):
            self.demo_accounts(options["demo_password"])
        self.stdout.write(self.style.SUCCESS("Service pilot catalog loaded."))

    def demo_accounts(self, password):
        if not settings.DEBUG:
            raise CommandError("Demo accounts are only created when DJANGO_DEBUG is true.")
        spoke_house = Provider.objects.get(slug="spoke-house")
        # username: (provider role, staff group, description)
        accounts = {
            "demo-customer": (None, None, "books appointments and posts jobs"),
            "demo-owner": ("owner", None, "Spoke House owner: listings, team, payouts"),
            "demo-manager": ("manager", None, "Spoke House manager: listings and quotes"),
            "demo-scheduler": ("scheduler", None, "Spoke House scheduler: hours and requests"),
            "demo-support": (None, "Marketplace support", "staff, read-only queues"),
            "demo-operations": (None, "Marketplace operations", "staff, can act on queues"),
        }
        User = get_user_model()
        for username, (role, group, description) in accounts.items():
            user, created = User.objects.get_or_create(
                username=username,
                defaults={"email": f"{username}@localstead.test", "is_staff": bool(group)},
            )
            if created:
                user.set_password(password)
                user.save()
            if role:
                ProviderMembership.objects.update_or_create(
                    provider=spoke_house, user=user, defaults={"role": role}
                )
            if group:
                user.groups.add(Group.objects.get(name=group))
            self.stdout.write(f"{username}: {description}")
        self.stdout.write(
            "Existing demo accounts keep their password. New ones use --demo-password."
        )
