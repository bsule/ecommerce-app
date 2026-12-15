from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny

from core.views import health
from items.views import BrandsView, CategoriesView, CategoryDetailView
from reviews.views import DeleteReviewView

urlpatterns = [
    path("api/reviews/<int:pk>/", DeleteReviewView.as_view(), name="review-delete"),
    path("api/health/", health),
    path("api/schema/", SpectacularAPIView.as_view(permission_classes=[AllowAny]), name="schema"),
    path("admin/", admin.site.urls),
    path("api/users/", include("users.urls")),
    path("api/items/", include("items.urls")),
    path("api/brands/", BrandsView.as_view(), name="brands"),
    path("api/categories/", CategoriesView.as_view(), name="categories"),
    path("api/categories/<slug:slug>/", CategoryDetailView.as_view(), name="category-detail"),
    path("api/cart/", include("cart.urls")),
    path("api/orders/", include("orders.urls")),
]

if settings.DEBUG:
    urlpatterns += [
        path(
            "api/docs/",
            SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny]),
        ),
    ]
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
