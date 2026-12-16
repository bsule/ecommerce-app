from rest_framework.permissions import SAFE_METHODS, BasePermission

VIEW = "services.view_marketplace_operations"
MANAGE = "services.manage_marketplace_operations"
SUPPORT_GROUP = "Marketplace support"
OPERATIONS_GROUP = "Marketplace operations"


def can_view(user):
    return bool(
        user
        and user.is_authenticated
        and user.is_staff
        and (user.has_perm(VIEW) or can_manage(user))
    )


def can_manage(user):
    return bool(user and user.is_authenticated and user.is_staff and user.has_perm(MANAGE))


class CanManageMarketplace(BasePermission):
    """Staff with the operations role: refunds, payouts, cancellations and moderation."""

    def has_permission(self, request, view):
        return can_manage(request.user)


class MarketplaceStaff(BasePermission):
    """Support staff can read the queues. Only operations staff can change anything."""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            return can_view(request.user)
        return can_manage(request.user)
