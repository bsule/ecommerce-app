from uuid import NAMESPACE_URL, uuid5

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from cart.models import CartItem
from items.models import items
from items.serializers import media_url
from orders.models import Order, OrderLine
from orders.views import calculate_quote
from reviews.models import Review
from reviews.views import update_rating


class Command(BaseCommand):
    help = "Add clearly labeled demo orders and reviews to the local catalog."

    @transaction.atomic
    def handle(self, *args, **options):
        products = list(
            items.objects.active().exclude(slug__contains="-demo-").order_by("slug")[:16]
        )
        if not products:
            raise CommandError("Seed the catalog before adding demo history.")

        users = get_user_model()
        buyer, _ = users.objects.get_or_create(
            username="demo-buyer", defaults={"email": "demo-buyer@example.invalid"}
        )
        reviewers = [
            users.objects.get_or_create(
                username=f"demo-reviewer-{number}",
                defaults={"first_name": "Demo", "last_name": f"Reviewer {number}"},
            )[0]
            for number in range(1, 4)
        ]
        for index, product in enumerate(products):
            for offset, reviewer in enumerate(reviewers):
                Review.objects.get_or_create(
                    item=product,
                    user=reviewer,
                    defaults={
                        "rating": 3 + (index + offset) % 3,
                        "title": "Demo review",
                        "body": "Sample feedback for checking the local review layout.",
                    },
                )
            update_rating(product)

        for index, product in enumerate(products[:3], 1):
            number = f"EC-DEMO-{index}"
            line = OrderLine(
                item=product,
                slug=product.slug,
                name=product.name,
                image=media_url(product.image),
                unit_price=product.price,
                quantity=1,
                line_total=product.price,
            )
            quote = calculate_quote([CartItem(item=product, quantity=1)])
            order, created = Order.objects.get_or_create(
                user=buyer,
                idempotency_key=uuid5(NAMESPACE_URL, f"ecom/local/demo-order/{index}"),
                defaults={
                    "number": number,
                    "status": [Order.Status.PAID, Order.Status.SHIPPED, Order.Status.DELIVERED][
                        index - 1
                    ],
                    "email": buyer.email,
                    "shipping_address": {
                        "full_name": "Demo Buyer",
                        "line1": "1 Example Way",
                        "line2": "",
                        "city": "Portland",
                        "region": "OR",
                        "postal_code": "97201",
                        "country": "US",
                    },
                    "payment": {"brand": "visa", "last4": "4242"},
                    **{name: quote[name] for name in ("subtotal", "shipping", "tax", "total")},
                },
            )
            if created:
                line.order = order
                line.save()
        self.stdout.write(self.style.SUCCESS("Demo order and review history is ready."))
