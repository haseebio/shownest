from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    LeadViewSet,
    PlatformUserViewSet,
    TenantViewSet,
    UsageView,
    ViewingViewSet,
)

router = DefaultRouter()
router.register("tenants", TenantViewSet, basename="tenant")
router.register("users", PlatformUserViewSet, basename="user")
router.register("leads", LeadViewSet, basename="lead")
router.register("viewings", ViewingViewSet, basename="viewing")

urlpatterns = [
    path("usage/", UsageView.as_view(), name="usage"),
    *router.urls,
]
