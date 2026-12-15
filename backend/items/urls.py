from django.urls import path

from reviews.views import ReviewSummaryView, ReviewsView

from .views import FacetsView, ItemDetailView, ItemListView, RelatedItemsView

urlpatterns = [
    path("", ItemListView.as_view(), name="item-list"),
    path("facets/", FacetsView.as_view(), name="item-facets"),
    path("<slug:slug>/", ItemDetailView.as_view(), name="item-detail"),
    path("<slug:slug>/reviews/", ReviewsView.as_view(), name="item-reviews"),
    path("<slug:slug>/reviews/summary/", ReviewSummaryView.as_view(), name="review-summary"),
    path("<slug:slug>/related/", RelatedItemsView.as_view(), name="item-related"),
]
