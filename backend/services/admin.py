from django.contrib import admin

from .models import Coverage, Listing, Provider

admin.site.register([Provider, Coverage, Listing])
