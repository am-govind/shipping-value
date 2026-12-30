"""Deep Construction-Linked Billing & Collections module."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.modules.audit import service as audit
from app.modules.sales.models import DemandNote


def mark_note_overdue(session: Session, note: DemandNote) -> bool:
    """Transition a due/partially_paid demand note to overdue with audit trail."""
    if note.status == "overdue":
        return False
    previous_status = note.status
    note.status = "overdue"
    audit.record(
        session,
        None,
        "buyer_demand_note.overdue",
        "buyer_demand_note",
        note.id,
        changes={"status": {"from": previous_status, "to": "overdue"}},
        tenant_id=note.tenant_id,
    )
    return True


# Re-export full CLP billing interface from sales.service for unified caller imports
from app.modules.sales.service import (  # noqa: E402, F401
    complete_construction_milestone,
    configure_milestone,
    create_receipt,
    decide_receipt,
    demand_note_pdf,
    list_demand_notes,
    list_milestones,
    list_receipts,
    recalculate_booking_notes,
)
