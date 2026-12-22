"""Unmanaged mirrors of the tables owned by services/api.

The api owns the schema and every product-data write. These models exist so
Django admin and the read-only DRF APIs can query the same PostgreSQL
database. managed=False everywhere: Django migrations never create, alter,
or drop these tables.
"""

import json

from django.db import models


class TextArrayField(models.JSONField):
    """PostgreSQL text[] read as a list; JSON text on sqlite (tests)."""

    def db_type(self, connection):
        if connection.vendor == "postgresql":
            return "text[]"
        return super().db_type(connection)

    def from_db_value(self, value, expression, connection):
        if isinstance(value, list):
            return value
        if value is None:
            return None
        return json.loads(value)


class Tenant(models.Model):
    id = models.UUIDField(primary_key=True)
    name = models.TextField()
    subdomain = models.TextField(null=True, blank=True)
    plan = models.TextField(null=True, blank=True)
    whatsapp_phone_number_id = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "tenants"
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class PlatformUser(models.Model):
    id = models.UUIDField(primary_key=True)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="users",
    )
    name = models.TextField()
    email = models.TextField()
    password_hash = models.TextField(null=True, blank=True)
    google_id = models.TextField(null=True, blank=True)
    role = models.TextField()
    created_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "users"
        ordering = ["-created_at"]

    def __str__(self):
        return self.email


class Listing(models.Model):
    id = models.UUIDField(primary_key=True)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="listings",
    )
    agent = models.ForeignKey(
        PlatformUser, on_delete=models.DO_NOTHING, db_column="agent_id",
        db_constraint=False, related_name="listings",
    )
    title = models.TextField()
    area = models.TextField()
    city = models.TextField()
    type = models.TextField()
    purpose = models.TextField()
    price_aed = models.BigIntegerField()
    beds = models.SmallIntegerField(null=True, blank=True)
    baths = models.SmallIntegerField(null=True, blank=True)
    size_sqft = models.IntegerField(null=True, blank=True)
    description = models.TextField(null=True, blank=True)
    photos = TextArrayField(default=list)
    status = models.TextField()
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "listings"
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


class Lead(models.Model):
    id = models.UUIDField(primary_key=True)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="leads",
    )
    name = models.TextField(null=True, blank=True)
    phone = models.TextField(null=True, blank=True)
    email = models.TextField(null=True, blank=True)
    source = models.TextField()
    status = models.TextField()
    needs_human = models.BooleanField(default=False)
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "leads"
        ordering = ["-created_at"]

    def __str__(self):
        return self.name or self.phone or str(self.id)


class Qualification(models.Model):
    id = models.UUIDField(primary_key=True)
    lead = models.ForeignKey(
        Lead, on_delete=models.DO_NOTHING, db_column="lead_id",
        db_constraint=False, related_name="qualifications",
    )
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="qualifications",
    )
    listing = models.ForeignKey(
        Listing, on_delete=models.DO_NOTHING, db_column="listing_id",
        db_constraint=False, null=True, blank=True,
        related_name="qualifications",
    )
    intent = models.TextField(null=True, blank=True)
    budget_min_aed = models.BigIntegerField(null=True, blank=True)
    budget_max_aed = models.BigIntegerField(null=True, blank=True)
    timeline = models.TextField(null=True, blank=True)
    area = models.TextField(null=True, blank=True)
    beds_needed = models.IntegerField(null=True, blank=True)
    score = models.IntegerField(null=True, blank=True)
    status = models.TextField()
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "qualifications"
        ordering = ["-created_at"]


class Viewing(models.Model):
    id = models.UUIDField(primary_key=True)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="viewings",
    )
    listing = models.ForeignKey(
        Listing, on_delete=models.DO_NOTHING, db_column="listing_id",
        db_constraint=False, related_name="viewings",
    )
    lead = models.ForeignKey(
        Lead, on_delete=models.DO_NOTHING, db_column="lead_id",
        db_constraint=False, related_name="viewings",
    )
    agent = models.ForeignKey(
        PlatformUser, on_delete=models.DO_NOTHING, db_column="agent_id",
        db_constraint=False, null=True, blank=True, related_name="viewings",
    )
    scheduled_at = models.DateTimeField()
    status = models.TextField()
    no_show_risk = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "viewings"
        ordering = ["-scheduled_at"]


class FollowUp(models.Model):
    id = models.UUIDField(primary_key=True)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.DO_NOTHING, db_column="tenant_id",
        db_constraint=False, related_name="follow_ups",
    )
    lead = models.ForeignKey(
        Lead, on_delete=models.DO_NOTHING, db_column="lead_id",
        db_constraint=False, related_name="follow_ups",
    )
    viewing = models.ForeignKey(
        Viewing, on_delete=models.DO_NOTHING, db_column="viewing_id",
        db_constraint=False, null=True, blank=True, related_name="follow_ups",
    )
    channel = models.TextField()
    step = models.TextField()
    scheduled_at = models.DateTimeField()
    sent_at = models.DateTimeField(null=True, blank=True)
    status = models.TextField()
    note = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "follow_ups"
        ordering = ["-scheduled_at"]
