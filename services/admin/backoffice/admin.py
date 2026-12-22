from django.contrib import admin

from .models import (
    FollowUp,
    Lead,
    Listing,
    PlatformUser,
    Qualification,
    Tenant,
    Viewing,
)


class ReadOnlyAdmin(admin.ModelAdmin):
    """Product data is owned by the api: view only, never add/change/delete."""

    actions = None

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_readonly_fields(self, request, obj=None):
        return [field.name for field in self.model._meta.fields]


@admin.register(Tenant)
class TenantAdmin(ReadOnlyAdmin):
    list_display = ["name", "subdomain", "plan", "created_at"]
    search_fields = ["name", "subdomain"]
    list_filter = ["plan"]


@admin.register(PlatformUser)
class PlatformUserAdmin(ReadOnlyAdmin):
    list_display = ["email", "name", "role", "tenant", "created_at"]
    search_fields = ["email", "name"]
    list_filter = ["role"]
    exclude = ["password_hash", "google_id"]


@admin.register(Listing)
class ListingAdmin(ReadOnlyAdmin):
    list_display = ["title", "area", "city", "purpose", "price_aed", "status"]
    search_fields = ["title", "area"]
    list_filter = ["status", "purpose", "type"]


@admin.register(Lead)
class LeadAdmin(ReadOnlyAdmin):
    list_display = ["name", "phone", "source", "status", "needs_human", "created_at"]
    search_fields = ["name", "phone", "email"]
    list_filter = ["source", "status", "needs_human"]


@admin.register(Qualification)
class QualificationAdmin(ReadOnlyAdmin):
    list_display = ["lead", "intent", "area", "score", "status", "created_at"]
    search_fields = ["area"]
    list_filter = ["status", "intent"]


@admin.register(Viewing)
class ViewingAdmin(ReadOnlyAdmin):
    list_display = ["listing", "lead", "scheduled_at", "status", "no_show_risk"]
    list_filter = ["status"]


@admin.register(FollowUp)
class FollowUpAdmin(ReadOnlyAdmin):
    list_display = ["lead", "channel", "step", "scheduled_at", "status"]
    search_fields = ["step"]
    list_filter = ["channel", "status"]
