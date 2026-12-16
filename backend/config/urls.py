from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from django.views.decorators.cache import cache_control
from django.views.static import serve
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny

from core.staff import BulkVisibility, Product, Products, ShipOrder, StaffOrders, StaffStats
from core.views import health
from items.views import BrandsView, CategoriesView, CategoryDetailView
from orders.stripe_checkout import PaymentConfig, ResumeStripePayment, StripePayment, StripeWebhook
from reviews.views import DeleteReviewView
from services.application_views import ApplicationView
from services.booking_views import (
    AlternativesView,
    AvailabilityView,
    BookingActionView,
    BookingsView,
    CalendarView,
    ProviderBookingsView,
    ProviderListingsView,
    ProviderListingView,
    ProvidersView,
)
from services.calendar_export import CalendarExportView
from services.calendar_import import CalendarImportView
from services.payment_views import ServicePaymentView
from services.preference_views import NotificationPreferenceView
from services.provider_views import CoverageView, ListingPreviewView
from services.quote_views import (
    AcceptOfferView,
    CloseJobView,
    JobOffersView,
    JobsView,
    MatchingJobsView,
    WithdrawOfferView,
)
from services.report_views import BookingIssuesView, ReportListingView
from services.review_views import PublicReviewsView, ReportReviewView, VerifyReviewView
from services.staff_views import (
    StaffApplicationDecisionView,
    StaffApplicationsView,
    StaffBookingActionView,
    StaffBookingsView,
    StaffPaymentsView,
    StaffReportResolveView,
    StaffReportsView,
    StaffSummaryView,
)
from services.stripe_checkout import StripeAppointmentCheckout, StripeAppointmentWebhook
from services.stripe_connect import ProviderConnectView, StripeAppointmentTransfer
from services.stripe_refunds import StripeAppointmentRefund
from services.team_views import RemoveTeamMemberView, StaffCalendarView, TeamView
from services.views import ServiceDetail, ServiceList

urlpatterns = [
    path("api/provider/<slug:slug>/stripe-connect/", ProviderConnectView.as_view()),
    path("api/bookings/<int:pk>/stripe-transfer/", StripeAppointmentTransfer.as_view()),
    path("api/bookings/<int:pk>/stripe-refund/", StripeAppointmentRefund.as_view()),
    path("api/bookings/<int:pk>/stripe-checkout/", StripeAppointmentCheckout.as_view()),
    path("api/services/stripe-webhook/", StripeAppointmentWebhook.as_view()),
    path("api/provider/<slug:slug>/team/<int:pk>/calendar/", StaffCalendarView.as_view()),
    path("api/provider/<slug:slug>/calendar/import/", CalendarImportView.as_view()),
    path("api/provider/<slug:slug>/team/", TeamView.as_view()),
    path("api/provider/<slug:slug>/team/<int:pk>/", RemoveTeamMemberView.as_view()),
    path("api/provider/<slug:slug>/calendar/export/", CalendarExportView.as_view()),
    path("api/service-reviews/<int:pk>/report/", ReportReviewView.as_view()),
    path("api/bookings/<int:pk>/payment/", ServicePaymentView.as_view()),
    path("api/service-jobs/<int:pk>/close/", CloseJobView.as_view()),
    path("api/service-jobs/<int:pk>/offers/<int:offer_id>/withdraw/", WithdrawOfferView.as_view()),
    path("api/service-jobs/", JobsView.as_view()),
    path("api/service-jobs/matching/", MatchingJobsView.as_view()),
    path("api/service-jobs/<int:pk>/offers/", JobOffersView.as_view()),
    path("api/service-jobs/<int:pk>/offers/<int:offer_id>/accept/", AcceptOfferView.as_view()),
    path("api/bookings/<int:pk>/review/", VerifyReviewView.as_view()),
    path("api/services/<slug:slug>/reviews/", PublicReviewsView.as_view()),
    path("api/provider/application/", ApplicationView.as_view()),
    path("api/reviews/<int:pk>/", DeleteReviewView.as_view(), name="review-delete"),
    path("api/health/", health),
    path("api/admin/stats/", StaffStats.as_view()),
    path("api/admin/products/", Products.as_view()),
    path("api/admin/products/<int:pk>/", Product.as_view()),
    path("api/admin/products/visibility/", BulkVisibility.as_view()),
    path("api/admin/orders/", StaffOrders.as_view()),
    path("api/admin/orders/<str:number>/", ShipOrder.as_view()),
    path("api/schema/", SpectacularAPIView.as_view(permission_classes=[AllowAny]), name="schema"),
    path("admin/", admin.site.urls),
    path("api/users/", include("users.urls")),
    path("api/items/", include("items.urls")),
    path("api/services/<slug:slug>/availability/", AvailabilityView.as_view()),
    path("api/bookings/", BookingsView.as_view()),
    path("api/bookings/<int:pk>/action/", BookingActionView.as_view()),
    path("api/bookings/<int:pk>/alternatives/", AlternativesView.as_view()),
    path("api/provider/", ProvidersView.as_view()),
    path("api/provider/<slug:slug>/calendar/", CalendarView.as_view()),
    path("api/provider/<slug:slug>/bookings/", ProviderBookingsView.as_view()),
    path("api/provider/<slug:slug>/listings/", ProviderListingsView.as_view()),
    path("api/provider/<slug:slug>/listings/<slug:listing_slug>/", ProviderListingView.as_view()),
    path(
        "api/provider/<slug:slug>/listings/<slug:listing_slug>/preview/",
        ListingPreviewView.as_view(),
    ),
    path("api/provider/<slug:slug>/coverage/", CoverageView.as_view()),
    path("api/services/<slug:slug>/report/", ReportListingView.as_view()),
    path("api/bookings/<int:pk>/issues/", BookingIssuesView.as_view()),
    path("api/notification-preferences/", NotificationPreferenceView.as_view()),
    path("api/staff/marketplace/summary/", StaffSummaryView.as_view()),
    path("api/staff/marketplace/applications/", StaffApplicationsView.as_view()),
    path(
        "api/staff/marketplace/applications/<int:pk>/decision/",
        StaffApplicationDecisionView.as_view(),
    ),
    path("api/staff/marketplace/reports/", StaffReportsView.as_view()),
    path(
        "api/staff/marketplace/reports/<str:kind>/<int:pk>/resolve/",
        StaffReportResolveView.as_view(),
    ),
    path("api/staff/marketplace/bookings/", StaffBookingsView.as_view()),
    path("api/staff/marketplace/bookings/<int:pk>/action/", StaffBookingActionView.as_view()),
    path("api/staff/marketplace/payments/", StaffPaymentsView.as_view()),
    path("api/services/", ServiceList.as_view()),
    path("api/services/<slug:slug>/", ServiceDetail.as_view()),
    path("api/brands/", BrandsView.as_view(), name="brands"),
    path("api/categories/", CategoriesView.as_view(), name="categories"),
    path("api/categories/<slug:slug>/", CategoryDetailView.as_view(), name="category-detail"),
    path("api/cart/", include("cart.urls")),
    path("api/orders/", include("orders.urls")),
    path("api/payments/config/", PaymentConfig.as_view()),
    path("api/payments/stripe/intent/", StripePayment.as_view()),
    path("api/payments/stripe/intent/<str:number>/", ResumeStripePayment.as_view()),
    path("api/payments/stripe/webhook/", StripeWebhook.as_view()),
]

if settings.DEBUG:
    urlpatterns += [
        path(
            "api/docs/",
            SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny]),
        ),
    ]
    urlpatterns += static(
        settings.MEDIA_URL,
        view=cache_control(public=True, max_age=300)(serve),
        document_root=settings.MEDIA_ROOT,
    )
