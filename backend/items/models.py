from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone
from django.utils.text import slugify


class Category(models.Model):
    name = models.CharField(max_length=50)
    slug = models.SlugField(unique=True, null=True)
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="children"
    )
    description = models.TextField(blank=True)
    image = models.ImageField(upload_to="categories/", blank=True, null=True)
    position = models.PositiveSmallIntegerField(default=0)

    def __str__(self):
        return self.name

    def clean(self):
        super().clean()
        if self.parent_id and any(node.pk == self.pk for node in self.parent.breadcrumbs()):
            raise ValidationError({"parent": "A category cannot be its own ancestor."})

    def breadcrumbs(self):
        current = self
        ancestors = []
        while current and current.pk not in {node.pk for node in ancestors}:
            ancestors.append(current)
            current = current.parent
        return ancestors[::-1]

    class Meta:
        verbose_name_plural = "Categories"
        ordering = ["position", "name"]


class Brand(models.Model):
    name = models.CharField(max_length=60, unique=True)
    slug = models.SlugField(unique=True)

    def __str__(self):
        return self.name


class ItemQuerySet(models.QuerySet):
    def active(self):
        return self.filter(is_active=True)


class items(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=220, unique=True, null=True, blank=True)
    description = models.TextField(blank=True, null=True)
    short_description = models.CharField(max_length=280, blank=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="items")
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name="items", null=True)
    review_avg = models.DecimalField(max_digits=3, decimal_places=2, default=0)
    total_reviews = models.PositiveIntegerField(default=0)
    price = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    compare_at_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    amount_in_stock = models.PositiveIntegerField(default=0)
    image = models.ImageField(upload_to="items/", null=True, blank=True)
    is_active = models.BooleanField(default=True)
    is_featured = models.BooleanField(default=False)
    sales_count = models.PositiveIntegerField(default=0)
    specs = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    objects = ItemQuerySet.as_manager()

    class Meta:
        verbose_name = "item"
        verbose_name_plural = "items"
        ordering = ["-is_featured", "-sales_count", "name", "id"]
        indexes = [
            models.Index(fields=[field])
            for field in ("price", "created_at", "sales_count", "review_avg")
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(compare_at_price__isnull=True)
                | models.Q(compare_at_price__gt=models.F("price")),
                name="compare_at_gt_price",
            )
        ]

    def __str__(self):
        return self.name

    def clean(self):
        super().clean()
        if not isinstance(self.specs, list) or any(
            not isinstance(spec, dict)
            or set(spec) != {"label", "value"}
            or not all(isinstance(value, str) and value.strip() for value in spec.values())
            for spec in self.specs
        ):
            raise ValidationError({"specs": "Provide a list of non-empty label and value pairs."})

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.name) or "product"
            slug = base
            suffix = 2
            while type(self).objects.exclude(pk=self.pk).filter(slug=slug).exists():
                slug = f"{base}-{suffix}"
                suffix += 1
            self.slug = slug
        return super().save(*args, **kwargs)

    @property
    def on_sale(self):
        return self.compare_at_price is not None and self.compare_at_price > self.price

    @property
    def discount_percent(self):
        if self.on_sale:
            return round((self.compare_at_price - self.price) / self.compare_at_price * 100)
        return 0

    @property
    def is_new(self):
        return self.created_at >= timezone.now() - timedelta(days=settings.NEW_ARRIVAL_DAYS)

    @property
    def in_stock(self):
        return self.amount_in_stock > 0


class ItemImage(models.Model):
    item = models.ForeignKey(items, related_name="images", on_delete=models.CASCADE)
    image = models.ImageField(upload_to="items/")
    alt = models.CharField(max_length=200, blank=True)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]
