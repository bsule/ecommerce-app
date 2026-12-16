from django.contrib import admin
from django.utils.html import format_html

from .models import Brand, Category, ItemImage, items


class ItemImageInline(admin.TabularInline):
    model = ItemImage
    extra = 0


@admin.register(items)
class ItemAdmin(admin.ModelAdmin):
    list_display = (
        "thumbnail",
        "name",
        "brand",
        "category",
        "price",
        "amount_in_stock",
        "is_active",
        "is_featured",
        "review_avg",
        "sales_count",
    )
    list_filter = ("category", "brand", "is_active", "is_featured")
    search_fields = ("name", "slug", "brand__name")
    list_editable = ("price", "amount_in_stock", "is_active", "is_featured")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("review_avg", "total_reviews", "sales_count", "created_at", "updated_at")
    inlines = [ItemImageInline]

    @admin.display(description="Image")
    def thumbnail(self, item):
        if not item.image:
            return ""
        return format_html(
            '<img src="{}" alt="" width="48" height="48" style="object-fit:contain">',
            item.image.url,
        )


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "parent", "position")
    list_editable = ("position",)
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Brand)
class BrandAdmin(admin.ModelAdmin):
    prepopulated_fields = {"slug": ("name",)}
    search_fields = ("name",)
