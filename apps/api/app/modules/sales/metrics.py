"""Scoped sales metrics interface for reporting composition."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.tenancy import branch_filter
from app.modules.sales.models import CallLog, Lead


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def get_lead_and_call_metrics(
    db: Session,
    ctx: RequestContext,
    *,
    cutoff: datetime | None = None,
    staff_id: uuid.UUID | None = None,
    source: str | None = None,
    primary_source: str | None = None,
) -> dict:
    """Return branch-scoped lead funnel, source quality, and call log metrics."""
    tenant_id = ctx.require_tenant()
    lead_stmt = select(Lead).where(Lead.tenant_id == tenant_id, branch_filter(Lead, ctx))
    all_leads = list(db.scalars(lead_stmt).all())

    source_options = sorted({l.source for l in all_leads if l.source})
    primary_source_options = sorted({l.primary_source for l in all_leads if l.primary_source})

    leads = [
        l for l in all_leads
        if (cutoff is None or _aware(l.created_at) >= cutoff)
        and (staff_id is None or l.assigned_to_id == staff_id or l.secondary_staff_id == staff_id)
        and (not source or l.source == source)
        and (not primary_source or l.primary_source == primary_source)
    ]

    total_leads = len(leads)
    unassigned_leads = sum(1 for l in leads if l.assigned_to_id is None)

    stage_order = [
        "new", "contacted", "qualified", "visit_booked", "visit_completed",
        "under_negotiation", "cold", "booked", "lost",
    ]
    stage_counts: dict[str, int] = {}
    for l in leads:
        stage_counts[l.status] = stage_counts.get(l.status, 0) + 1
    ordered_stages = [s for s in stage_order if s in stage_counts] + [s for s in sorted(stage_counts) if s not in stage_order]
    stage_distribution = [
        {
            "stage": s,
            "count": stage_counts[s],
            "percentage": round((stage_counts[s] / total_leads) * 100, 1) if total_leads else 0.0,
        }
        for s in ordered_stages
    ]

    src_counts: dict[str, int] = {}
    for l in leads:
        k = l.source or "unknown"
        src_counts[k] = src_counts.get(k, 0) + 1
    source_distribution = [
        {
            "source": k,
            "count": v,
            "percentage": round((v / total_leads) * 100, 1) if total_leads else 0.0,
        }
        for k, v in sorted(src_counts.items(), key=lambda x: -x[1])
    ]

    source_quality = []
    for k, cnt in sorted(src_counts.items(), key=lambda x: -x[1]):
        src_leads = [l for l in leads if (l.source or "unknown") == k]
        qualified = sum(1 for l in src_leads if l.status in {"qualified", "visit_booked", "visit_completed", "under_negotiation", "booked"})
        booked = sum(1 for l in src_leads if l.status == "booked")
        lost = sum(1 for l in src_leads if l.status == "lost")
        source_quality.append({
            "source": k,
            "total": cnt,
            "qualified": qualified,
            "booked": booked,
            "lost": lost,
            "conversion_rate": round((booked / cnt) * 100, 1) if cnt else 0.0,
        })

    funnel_stages = ["new", "contacted", "qualified", "visit_booked", "visit_completed", "under_negotiation", "booked"]
    funnel = []
    for idx, st in enumerate(funnel_stages):
        reached = sum(1 for l in leads if l.status in funnel_stages[idx:])
        prev_count = funnel[-1]["count"] if funnel else total_leads
        funnel.append({
            "stage": st,
            "count": reached,
            "from_total_pct": round((reached / total_leads) * 100, 1) if total_leads else 0.0,
            "step_pct": round((reached / prev_count) * 100, 1) if prev_count else 0.0,
        })

    call_stmt = select(CallLog).where(CallLog.tenant_id == tenant_id, branch_filter(CallLog, ctx))
    if cutoff:
        call_stmt = call_stmt.where(CallLog.occurred_at >= cutoff)
    if staff_id:
        call_stmt = call_stmt.where(CallLog.staff_id == staff_id)
    calls = list(db.scalars(call_stmt).all())

    return {
        "leads": leads,
        "calls": calls,
        "source_options": source_options,
        "primary_source_options": primary_source_options,
        "total_leads": total_leads,
        "unassigned_leads": unassigned_leads,
        "pipeline_stages": len(stage_counts),
        "lead_sources": len(src_counts),
        "calls_logged": len(calls),
        "calls_connected": sum(1 for c in calls if c.status in ("answered", "connected")),
        "stage_distribution": stage_distribution,
        "source_distribution": source_distribution,
        "source_quality": source_quality,
        "funnel": funnel,
    }
