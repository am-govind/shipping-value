"""Sales-lead visibility policy registered into core.tenancy."""

from sqlalchemy import ColumnElement, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.tenancy import is_salesperson_scoped, register_visibility_policy
from app.modules.branches.cascade import BranchCascadeContext, move_to_branch, register_branch_cascade
from app.modules.sales.models import (
    Booking,
    BuyerPaymentReceipt,
    DemandNote,
    InventoryReservation,
    Lead,
    PaymentMilestone,
    Project,
    SalesUnit,
)


def _sales_lead_list_predicate(model: type, ctx: RequestContext) -> ColumnElement[bool]:
    if not is_salesperson_scoped(ctx):
        return true()
    return model.assigned_to_id == ctx.user_id  # type: ignore[attr-defined]


def _sales_lead_item_predicate(_session: Session, obj: object, ctx: RequestContext) -> bool:
    if not is_salesperson_scoped(ctx):
        return True
    return getattr(obj, "assigned_to_id", None) == ctx.user_id


register_visibility_policy(
    "sales_leads",
    list_predicate=_sales_lead_list_predicate,
    item_predicate=_sales_lead_item_predicate,
)


def _reassign_sales_branch(cascade: BranchCascadeContext) -> int:
    changed = 0
    projects = cascade.session.scalars(
        select(Project).where(
            Project.tenant_id == cascade.tenant_id,
            (Project.property_id == cascade.property_id)
            | (Project.source_deal_id.in_(cascade.deal_ids) if cascade.deal_ids else False),
        )
    ).all()
    for project in projects:
        changed += move_to_branch(cascade.session, cascade.ctx, project, cascade.branch_id, "project")
    project_ids = [project.id for project in projects]
    if not project_ids:
        return changed

    units = cascade.session.scalars(
        select(SalesUnit).where(SalesUnit.tenant_id == cascade.tenant_id, SalesUnit.project_id.in_(project_ids))
    ).all()
    for unit in units:
        changed += move_to_branch(cascade.session, cascade.ctx, unit, cascade.branch_id, "sales_unit")
    unit_ids = [unit.id for unit in units]

    for lead in cascade.session.scalars(
        select(Lead).where(Lead.tenant_id == cascade.tenant_id, Lead.project_id.in_(project_ids))
    ).all():
        changed += move_to_branch(cascade.session, cascade.ctx, lead, cascade.branch_id, "lead")

    for milestone in cascade.session.scalars(
        select(PaymentMilestone).where(PaymentMilestone.tenant_id == cascade.tenant_id, PaymentMilestone.project_id.in_(project_ids))
    ).all():
        changed += move_to_branch(cascade.session, cascade.ctx, milestone, cascade.branch_id, "project_payment_milestone")

    if not unit_ids:
        return changed

    for res in cascade.session.scalars(
        select(InventoryReservation).where(InventoryReservation.tenant_id == cascade.tenant_id, InventoryReservation.unit_id.in_(unit_ids))
    ).all():
        changed += move_to_branch(cascade.session, cascade.ctx, res, cascade.branch_id, "reservation")

    bookings = cascade.session.scalars(
        select(Booking).where(Booking.tenant_id == cascade.tenant_id, Booking.unit_id.in_(unit_ids))
    ).all()
    for booking in bookings:
        changed += move_to_branch(cascade.session, cascade.ctx, booking, cascade.branch_id, "booking")
    if not bookings:
        return changed

    demand_notes = cascade.session.scalars(
        select(DemandNote).where(DemandNote.tenant_id == cascade.tenant_id, DemandNote.booking_id.in_([b.id for b in bookings]))
    ).all()
    for note in demand_notes:
        changed += move_to_branch(cascade.session, cascade.ctx, note, cascade.branch_id, "demand_note")
    if demand_notes:
        for receipt in cascade.session.scalars(
            select(BuyerPaymentReceipt).where(
                BuyerPaymentReceipt.tenant_id == cascade.tenant_id,
                BuyerPaymentReceipt.demand_note_id.in_([n.id for n in demand_notes]),
            )
        ).all():
            changed += move_to_branch(cascade.session, cascade.ctx, receipt, cascade.branch_id, "buyer_payment_receipt")
    return changed


register_branch_cascade(_reassign_sales_branch, order=30)
