from django.core.validators import RegexValidator
from django.db import models


class Provider(models.Model):
    name = models.CharField(max_length=100)
    slug = models.SlugField(unique=True)
    neighborhood = models.CharField(max_length=100)
    approved = models.BooleanField(default=False)

    def __str__(self):
        return self.name


class Coverage(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="coverage")
    zip_code = models.CharField(
        max_length=5, validators=[RegexValidator(r"^[0-9]{5}$")], db_index=True
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "zip_code"], name="services_unique_provider_zip"
            ),
        ]


class Listing(models.Model):
    provider = models.ForeignKey(Provider, on_delete=models.PROTECT, related_name="listings")
    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=60, db_index=True)
    description = models.TextField()
    scope = models.TextField(help_text="One inclusion per line.")
    price_cents = models.PositiveIntegerField()
    duration_minutes = models.PositiveSmallIntegerField()
    published = models.BooleanField(default=False)

    def __str__(self):
        return self.title
