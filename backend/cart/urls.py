from django.urls import path

from .views import AddLineView, CartLineView, CartView, MergeCartView

urlpatterns = [
    path("", CartView.as_view(), name="cart-detail"),
    path("lines/", AddLineView.as_view(), name="cart-add"),
    path("lines/<int:item_id>/", CartLineView.as_view(), name="cart-line"),
    path("merge/", MergeCartView.as_view(), name="cart-merge"),
]
