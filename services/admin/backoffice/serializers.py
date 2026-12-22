from rest_framework import serializers

from .models import Lead, PlatformUser, Tenant, Viewing


class TenantSerializer(serializers.ModelSerializer):
    user_count = serializers.IntegerField(read_only=True)
    lead_count = serializers.IntegerField(read_only=True)
    listing_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Tenant
        fields = [
            "id", "name", "subdomain", "plan", "whatsapp_phone_number_id",
            "created_at", "user_count", "lead_count", "listing_count",
        ]


class PlatformUserSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = PlatformUser
        # password_hash and google_id never leave this service.
        fields = ["id", "tenant_id", "name", "email", "role", "created_at"]


class LeadSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Lead
        fields = [
            "id", "tenant_id", "name", "phone", "email", "source", "status",
            "needs_human", "created_at", "updated_at",
        ]


class ViewingSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)
    listing_id = serializers.UUIDField(read_only=True)
    lead_id = serializers.UUIDField(read_only=True)
    agent_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Viewing
        fields = [
            "id", "tenant_id", "listing_id", "lead_id", "agent_id",
            "scheduled_at", "status", "no_show_risk", "created_at",
            "updated_at",
        ]
