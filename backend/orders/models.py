from django.conf import settings
from django.db import models


class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        SHIPPED = "shipped", "Shipped"
        DELIVERED = "delivered", "Delivered"
        CANCELLED = "cancelled", "Cancelled"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    number = models.CharField(max_length=15, unique=True)
    idempotency_key = models.UUIDField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PAID)
    email = models.EmailField()
    shipping_address = models.JSONField()
    subtotal = models.DecimalField(max_digits=18, decimal_places=2)
    shipping = models.DecimalField(max_digits=18, decimal_places=2)
    tax = models.DecimalField(max_digits=18, decimal_places=2)
    total = models.DecimalField(max_digits=18, decimal_places=2)
    payment = models.JSONField()
    stripe_intent_id = models.CharField(max_length=255, null=True, blank=True, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        constraints = [
            models.UniqueConstraint(fields=["user", "idempotency_key"], name="order_idempotency")
        ]


class OrderLine(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    item = models.ForeignKey("items.items", on_delete=models.SET_NULL, null=True)
    slug = models.SlugField(max_length=220)
    name = models.CharField(max_length=200)
    image = models.URLField(blank=True, null=True)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField()
    line_total = models.DecimalField(max_digits=18, decimal_places=2)

    class Meta:
        ordering = ["pk"]
