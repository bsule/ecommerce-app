from django.contrib import admin

from .models import CalendarDay, Coverage, Listing, Provider, ProviderMembership

admin.site.register([Provider, Coverage, Listing, CalendarDay, ProviderMembership])
