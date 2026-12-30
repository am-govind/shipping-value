"""SQLAlchemy models for Lead & Portal Integrations."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TenantScopedMixin, TimestampMixin, utcnow


class IntegrationConnection(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "integration_connections"
    __table_args__ = (
        UniqueConstraint("tenant_id", "provider", name="uq_integration_tenant_provider"),
    )

    provider: Mapped[str] = mapped_column(String(40), index=True)
    status: Mapped[str] = mapped_column(String(24), default="disconnected")  # disconnected | connected | error
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    credentials: Mapped[dict] = mapped_column(JSON, default=dict)
    webhook_secret: Mapped[str] = mapped_column(String(120))
    default_branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"))
    default_project_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("projects.id", ondelete="SET NULL"))
    default_assignee_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    leads_captured: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)


class IntegrationLog(IdMixin, TenantScopedMixin, Base):
    __tablename__ = "integration_logs"
    __table_args__ = (
        Index("ix_integration_logs_tenant_provider_created", "tenant_id", "provider", "created_at"),
    )

    provider: Mapped[str] = mapped_column(String(40), index=True)
    direction: Mapped[str] = mapped_column(String(16), default="inbound")  # inbound | test | poll
    status: Mapped[str] = mapped_column(String(24), default="success")  # success | duplicate | failed
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="SET NULL"))
    external_id: Mapped[str | None] = mapped_column(String(160))
    payload_preview: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
