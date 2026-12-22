from django.db.models import Count
from django.http import JsonResponse
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ReadOnlyModelViewSet

from .models import Lead, Listing, PlatformUser, Tenant, Viewing
from .serializers import (
    LeadSerializer,
    PlatformUserSerializer,
    TenantSerializer,
    ViewingSerializer,
)


def health(request):
    return JsonResponse({"status": "ok", "service": "admin", "phase": 4})


def tenant_queryset():
    return Tenant.objects.annotate(
        user_count=Count("users", distinct=True),
        lead_count=Count("leads", distinct=True),
        listing_count=Count("listings", distinct=True),
    ).order_by("-created_at")


class TenantViewSet(ReadOnlyModelViewSet):
    serializer_class = TenantSerializer
    queryset = tenant_queryset()


class PlatformUserViewSet(ReadOnlyModelViewSet):
    serializer_class = PlatformUserSerializer

    def get_queryset(self):
        qs = PlatformUser.objects.all()
        tenant = self.request.query_params.get("tenant") or self.request.query_params.get("tenant_id")
        if tenant:
            qs = qs.filter(tenant_id=tenant)
        role = self.request.query_params.get("role")
        if role:
            qs = qs.filter(role=role)
        return qs


class LeadViewSet(ReadOnlyModelViewSet):
    serializer_class = LeadSerializer

    def get_queryset(self):
        qs = Lead.objects.all()
        params = self.request.query_params
        tenant = params.get("tenant") or params.get("tenant_id")
        if tenant:
            qs = qs.filter(tenant_id=tenant)
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        if params.get("source"):
            qs = qs.filter(source=params["source"])
        return qs


class ViewingViewSet(ReadOnlyModelViewSet):
    serializer_class = ViewingSerializer

    def get_queryset(self):
        qs = Viewing.objects.all()
        params = self.request.query_params
        tenant = params.get("tenant") or params.get("tenant_id")
        if tenant:
            qs = qs.filter(tenant_id=tenant)
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        return qs


class UsageView(APIView):
    def get(self, request):
        leads_by_source = {
            row["source"]: row["count"]
            for row in Lead.objects.values("source").annotate(count=Count("id"))
        }
        viewings_by_status = {
            row["status"]: row["count"]
            for row in Viewing.objects.values("status").annotate(count=Count("id"))
        }
        return Response(
            {
                "tenants": Tenant.objects.count(),
                "users": PlatformUser.objects.count(),
                "listings": Listing.objects.count(),
                "leads": Lead.objects.count(),
                "viewings": Viewing.objects.count(),
                "leadsBySource": leads_by_source,
                "viewingsByStatus": viewings_by_status,
            }
        )
