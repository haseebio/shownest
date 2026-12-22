import hmac

from django.conf import settings
from rest_framework import exceptions, permissions
from rest_framework.authentication import BaseAuthentication


class AdminKeyAuthentication(BaseAuthentication):
    """No user auth; exists so 401 responses carry a WWW-Authenticate header."""

    def authenticate(self, request):
        return None

    def authenticate_header(self, request):
        return 'ApiKey realm="admin"'


class HasAdminKey(permissions.BasePermission):
    """Allow only requests whose X-Admin-Key matches ADMIN_API_KEY."""

    def has_permission(self, request, view):
        expected = settings.ADMIN_API_KEY
        provided = request.headers.get("X-Admin-Key", "")
        if not provided:
            raise exceptions.NotAuthenticated("X-Admin-Key header is required.")
        if not expected or not hmac.compare_digest(provided, expected):
            raise exceptions.PermissionDenied("Invalid admin key.")
        return True
