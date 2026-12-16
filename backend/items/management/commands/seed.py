import json
import shutil
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from items.models import Brand, Category, items

CATEGORY_TREE = {
    "Computers": {"laptops": "Laptops", "tablets": "Tablets"},
    "Mobile": {"phones": "Phones", "wearables": "Wearables"},
    "Entertainment": {"tv": "TVs", "gaming": "Gaming", "audio": "Audio"},
    "Accessories": {"keyboards-mice": "Keyboards & Mice", "trackers": "Trackers"},
}


class Command(BaseCommand):
    help = "Load the demo catalog and copy its product images into local media."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset", action="store_true", help="Restore existing fixture products."
        )

        parser.add_argument(
            "--bulk", type=int, default=0, help="Add this many reproducible demo variants."
        )

    @transaction.atomic
    def handle(self, *args, **options):
        bulk = options["bulk"]
        if not 0 <= bulk <= 10_000:
            raise CommandError("--bulk must be between 0 and 10000.")
        fixture = Path(__file__).resolve().parents[2] / "fixtures" / "catalog.json"
        retired = json.loads(fixture.with_name("retired_catalog.json").read_text())
        items.objects.filter(slug__in=retired, is_active=True).update(is_active=False)
        media = settings.MEDIA_ROOT / "items"
        media.mkdir(parents=True, exist_ok=True)
        categories = {}
        for position, (name, children) in enumerate(CATEGORY_TREE.items()):
            parent, _ = Category.objects.get_or_create(
                slug=slugify(name), defaults={"name": name, "position": position}
            )
            for child_position, (slug, label) in enumerate(children.items()):
                categories[slug], _ = Category.objects.get_or_create(
                    slug=slug,
                    defaults={"name": label, "parent": parent, "position": child_position},
                )

        now = timezone.now()
        templates = []
        for index, row in enumerate(json.loads(fixture.read_text())):
            brand, _ = Brand.objects.get_or_create(
                slug=slugify(row["brand"]), defaults={"name": row["brand"]}
            )
            image = row["image"]
            destination = media / image
            if not destination.exists() or options["reset"]:
                shutil.copy2(settings.BASE_DIR / "seed_media" / "items" / image, destination)
            price = Decimal(str(row["price"]))
            compare_at = Decimal(row["compare_at_price"]) if row["compare_at_price"] else None
            description = row["description"] or ""
            values = {
                "name": row["name"],
                "description": description,
                "short_description": description[:280].rsplit(" ", 1)[0]
                if len(description) > 280
                else description,
                "category": categories[row["category"]],
                "brand": brand,
                "image": f"items/{image}",
                "price": price,
                "compare_at_price": compare_at if compare_at and compare_at > price else None,
                "amount_in_stock": row["amount_in_stock"],
                "is_featured": "featured" in row["flags"],
                "sales_count": 150 - index if "best-seller" in row["flags"] else 0,
                "created_at": now - timedelta(days=index + (4 if "new" in row["flags"] else 90)),
                "specs": [
                    {"label": "Brand", "value": brand.name},
                    {"label": "Category", "value": categories[row["category"]].name},
                    *row["specs"],
                ],
            }
            save = (
                items.objects.update_or_create if options["reset"] else items.objects.get_or_create
            )
            save(slug=row["slug"], defaults=values)
            templates.append((row["slug"], values))

        if bulk:
            variants = []
            for index in range(bulk):
                slug, values = templates[index % len(templates)]
                variant = {
                    **values,
                    "name": f"{values['name']} (Demo {index + 1})",
                    "is_featured": False,
                    "sales_count": 0,
                }
                variants.append(items(slug=f"{slug}-demo-{index + 1}", **variant))
            items.objects.bulk_create(variants, batch_size=250, ignore_conflicts=True)
        self.stdout.write(self.style.SUCCESS("Demo catalog loaded."))
