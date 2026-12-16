from rest_framework import throttling
from rest_framework.permissions import SAFE_METHODS


class ScopedRateThrottle(throttling.ScopedRateThrottle):
    """Scoped throttle where scopes ending in ``_write`` only count unsafe requests."""

    def allow_request(self, request, view):
        scope = getattr(view, "throttle_scope", "") or ""
        if scope.endswith("_write") and request.method in SAFE_METHODS:
            return True
        return super().allow_request(request, view)
