from django.contrib import admin

from .models import Review


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ("item", "user", "rating", "title", "created_at")
    list_filter = ("rating",)
    search_fields = ("item__name", "title", "user__username")
    readonly_fields = ("created_at",)
