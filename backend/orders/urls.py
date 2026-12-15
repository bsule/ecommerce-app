from django.urls import path

from .views import OrderDetailView, OrdersView, QuoteView

urlpatterns = [
    path("", OrdersView.as_view(), name="orders"),
    path("quote/", QuoteView.as_view(), name="order-quote"),
    path("<str:number>/", OrderDetailView.as_view(), name="order-detail"),
]
