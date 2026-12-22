import uuid
from datetime import timedelta

from django.db import connection
from django.test import TestCase, override_settings
from django.utils import timezone

from .models import (
    FollowUp,
    Lead,
    Listing,
    PlatformUser,
    Qualification,
    Tenant,
    Viewing,
)

MODELS = [Tenant, PlatformUser, Listing, Lead, Qualification, Viewing, FollowUp]
KEY = {"HTTP_X_ADMIN_KEY": "test-admin-key"}


@override_settings(ADMIN_API_KEY="test-admin-key")
class BackofficeApiTests(TestCase):
    @classmethod
    def setUpClass(cls):
        # Unmanaged models: create their tables explicitly for the test DB.
        with connection.schema_editor() as editor:
            for model in MODELS:
                editor.create_model(model)
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        with connection.schema_editor() as editor:
            for model in reversed(MODELS):
                editor.delete_model(model)

    @classmethod
    def setUpTestData(cls):
        now = timezone.now()
        cls.tenant_a = Tenant.objects.create(
            id=uuid.uuid4(), name="Agency A", subdomain="agency-a",
            plan="pilot", created_at=now,
        )
        cls.tenant_b = Tenant.objects.create(
            id=uuid.uuid4(), name="Agency B", subdomain="agency-b",
            plan=None, created_at=now,
        )
        cls.user_a = PlatformUser.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, name="Agent A",
            email="a@example.com", role="owner", created_at=now,
        )
        PlatformUser.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_b, name="Agent B",
            email="b@example.com", role="agent", created_at=now,
        )
        cls.listing = Listing.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, agent=cls.user_a,
            title="Marina flat", area="Dubai Marina", city="Dubai",
            type="apartment", purpose="rent", price_aed=90000, beds=2,
            baths=2, size_sqft=1100, description=None, photos=[],
            status="active", created_at=now, updated_at=now,
        )
        cls.lead_wa = Lead.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, name="Buyer One",
            phone="+971500000001", email=None, source="whatsapp",
            status="qualified", needs_human=False,
            created_at=now, updated_at=now,
        )
        Lead.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, name="Buyer Two",
            phone=None, email="two@example.com", source="web",
            status="new", needs_human=True, created_at=now, updated_at=now,
        )
        Lead.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_b, name="Buyer Three",
            phone="+971500000003", email=None, source="whatsapp",
            status="new", needs_human=False, created_at=now, updated_at=now,
        )
        Viewing.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, listing=cls.listing,
            lead=cls.lead_wa, agent=cls.user_a,
            scheduled_at=now + timedelta(days=1), status="booked",
            no_show_risk=20, created_at=now, updated_at=now,
        )
        Viewing.objects.create(
            id=uuid.uuid4(), tenant=cls.tenant_a, listing=cls.listing,
            lead=cls.lead_wa, agent=cls.user_a,
            scheduled_at=now + timedelta(days=2), status="completed",
            no_show_risk=None, created_at=now, updated_at=now,
        )

    def test_health(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), {"status": "ok", "service": "admin", "phase": 4}
        )

    def test_missing_key_is_401(self):
        response = self.client.get("/api/usage/")
        self.assertEqual(response.status_code, 401)

    def test_wrong_key_is_403(self):
        response = self.client.get(
            "/api/usage/", HTTP_X_ADMIN_KEY="wrong-key"
        )
        self.assertEqual(response.status_code, 403)

    def test_usage_counts(self):
        response = self.client.get("/api/usage/", **KEY)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "tenants": 2,
                "users": 2,
                "listings": 1,
                "leads": 3,
                "viewings": 2,
                "leadsBySource": {"whatsapp": 2, "web": 1},
                "viewingsByStatus": {"booked": 1, "completed": 1},
            },
        )

    def test_tenant_list_counts(self):
        response = self.client.get("/api/tenants/", **KEY)
        self.assertEqual(response.status_code, 200)
        results = {row["name"]: row for row in response.json()["results"]}
        self.assertEqual(results["Agency A"]["user_count"], 1)
        self.assertEqual(results["Agency A"]["lead_count"], 2)
        self.assertEqual(results["Agency A"]["listing_count"], 1)
        self.assertEqual(results["Agency B"]["lead_count"], 1)
        self.assertEqual(results["Agency B"]["listing_count"], 0)

    def test_tenant_detail(self):
        response = self.client.get(f"/api/tenants/{self.tenant_a.id}/", **KEY)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["subdomain"], "agency-a")

    def test_users_list_hides_secrets(self):
        response = self.client.get("/api/users/", **KEY)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["count"], 2)
        for row in response.json()["results"]:
            self.assertNotIn("password_hash", row)
            self.assertNotIn("google_id", row)

    def test_leads_filters(self):
        by_source = self.client.get("/api/leads/?source=whatsapp", **KEY)
        self.assertEqual(by_source.json()["count"], 2)
        by_status = self.client.get("/api/leads/?status=new", **KEY)
        self.assertEqual(by_status.json()["count"], 2)
        by_tenant = self.client.get(
            f"/api/leads/?tenant={self.tenant_b.id}", **KEY
        )
        self.assertEqual(by_tenant.json()["count"], 1)

    def test_viewings_list(self):
        response = self.client.get("/api/viewings/", **KEY)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["count"], 2)

    def test_write_methods_rejected(self):
        response = self.client.post("/api/tenants/", {}, **KEY)
        self.assertEqual(response.status_code, 405)
