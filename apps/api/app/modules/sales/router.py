import uuid

from fastapi import APIRouter, File, Form, Response, UploadFile

from app.core.deps import DB, StorageDep, TenantCtx, requires
from app.core.features import feature_gate
from app.core.permissions import P
from app.modules.sales import service
from app.modules.sales.schemas import (
    BookingOut,
    BrokerIn,
    BrokerInviteIn,
    BrokerOut,
    BuyerReceiptDecision,
    BuyerReceiptIn,
    BuyerReceiptOut,
    CallLogIn,
    CallLogOut,
    CommissionOut,
    CommissionPayIn,
    DemandNoteListOut,
    DemandNoteOut,
    LeadActivityIn,
    LeadActivityOut,
    LeadImportJobOut,
    LeadIn,
    LeadOut,
    LeadUpdateIn,
    MilestoneIn,
    MilestoneOut,
    MilestoneUpdate,
    ProjectFromDealIn,
    ProjectIn,
    ProjectOut,
    ReservationDecision,
    ReservationIn,
    ReservationOut,
    StaffMemberOut,
    UnitIn,
    UnitOut,
)

router = APIRouter(
    prefix="/sales",
    tags=["sales"],
    dependencies=[feature_gate("project_sales", "Project Sales is disabled for this organization")],
)


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(db: DB, ctx: TenantCtx):
    return service.list_projects(db, ctx)


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(body: ProjectIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.create_project(db, ctx, body)


@router.post("/projects/from-deals/{deal_id}", response_model=ProjectOut, status_code=201)
def convert_deal(deal_id: uuid.UUID, body: ProjectFromDealIn, db: DB, ctx=requires(P.DEAL_WRITE, P.PROJECT_WRITE)):
    return service.convert_deal(db, ctx, deal_id, body)


@router.get("/projects/{project_id}/units", response_model=list[UnitOut])
def list_units(project_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_READ)):
    return service.list_units(db, ctx, project_id)


@router.post("/projects/{project_id}/units", response_model=UnitOut, status_code=201)
def create_unit(project_id: uuid.UUID, body: UnitIn, db: DB, ctx: TenantCtx):
    return service.create_unit(db, ctx, project_id, body)


@router.get("/brokers", response_model=list[BrokerOut])
def list_brokers(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_brokers(db, ctx)


@router.post("/brokers", response_model=BrokerOut, status_code=201)
def create_broker(body: BrokerIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.create_broker(db, ctx, body)


@router.get("/leads", response_model=list[LeadOut])
def list_leads(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_leads(db, ctx)


@router.post("/leads", response_model=LeadOut, status_code=201)
def create_lead(body: LeadIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.create_lead(db, ctx, body)


@router.post("/leads/import", response_model=LeadImportJobOut, status_code=202)
def import_leads(
    db: DB,
    storage: StorageDep,
    file: UploadFile = File(...),
    default_source: str = Form("direct"),
    project_id: uuid.UUID | None = Form(None),
    assigned_to_id: uuid.UUID | None = Form(None),
    ctx=requires(P.SALES_WRITE),
):
    return service.import_leads(
        db,
        ctx,
        storage,
        file,
        default_source=default_source,
        project_id=project_id,
        assigned_to_id=assigned_to_id,
    )


@router.get("/leads/imports", response_model=list[LeadImportJobOut])
def list_lead_imports(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_lead_imports(db, ctx)


@router.get("/leads/imports/{job_id}", response_model=LeadImportJobOut)
def get_lead_import(job_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    return service.get_lead_import(db, ctx, job_id)


@router.get("/leads/{lead_id}", response_model=LeadOut)
def get_lead(lead_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    return service.get_lead(db, ctx, lead_id)


@router.patch("/leads/{lead_id}", response_model=LeadOut)
def update_lead(lead_id: uuid.UUID, body: LeadUpdateIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.update_lead(db, ctx, lead_id, body)


@router.get("/staff", response_model=list[StaffMemberOut])
def list_staff(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_staff(db, ctx)


@router.get("/calls")
def list_calls(
    db: DB,
    ctx=requires(P.SALES_READ),
    staff_id: uuid.UUID | None = None,
    days: int | None = None,
    direction: str | None = None,
    status: str | None = None,
    q: str | None = None,
    min_duration_sec: int | None = None,
    unique_only: bool = False,
) -> dict:
    return service.list_calls(
        db,
        ctx,
        staff_id=staff_id,
        days=days,
        direction=direction,
        status=status,
        q=q,
        min_duration_sec=min_duration_sec,
        unique_only=unique_only,
    )


@router.post("/calls", response_model=CallLogOut, status_code=201)
def create_call(body: CallLogIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.create_call(db, ctx, body)


@router.get("/leads/{lead_id}/activities", response_model=list[LeadActivityOut])
def list_lead_activities(lead_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    return service.list_lead_activities(db, ctx, lead_id)


@router.post("/leads/{lead_id}/activities", response_model=LeadActivityOut, status_code=201)
def create_lead_activity(lead_id: uuid.UUID, body: LeadActivityIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.create_lead_activity(db, ctx, lead_id, body)


@router.post("/units/{unit_id}/reservations", response_model=ReservationOut, status_code=201)
def reserve_unit(unit_id: uuid.UUID, body: ReservationIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.reserve_unit(db, ctx, unit_id, body)


@router.get("/reservations", response_model=list[ReservationOut])
def list_reservations(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_reservations(db, ctx)


@router.get("/bookings", response_model=list[BookingOut])
def list_bookings(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_bookings(db, ctx)


@router.post("/reservations/{reservation_id}/decision", response_model=ReservationOut)
def decide_reservation(reservation_id: uuid.UUID, body: ReservationDecision, db: DB, ctx=requires(P.SALES_APPROVE)):
    return service.decide_reservation(db, ctx, reservation_id, body)


@router.get("/projects/{project_id}/milestones", response_model=list[MilestoneOut])
def list_milestones(project_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    return service.list_milestones(db, ctx, project_id)


@router.post("/projects/{project_id}/milestones", response_model=MilestoneOut, status_code=201)
def create_milestone(project_id: uuid.UUID, body: MilestoneIn, db: DB, ctx=requires(P.BILLING_WRITE)):
    return service.create_milestone(db, ctx, project_id, body)


@router.patch("/projects/{project_id}/milestones/{milestone_id}", response_model=MilestoneOut)
def update_milestone(
    project_id: uuid.UUID, milestone_id: uuid.UUID, body: MilestoneUpdate, db: DB, ctx=requires(P.BILLING_WRITE)
):
    return service.update_milestone(db, ctx, project_id, milestone_id, body)


@router.post("/milestones/{milestone_id}/complete", response_model=list[DemandNoteOut])
def complete_milestone(milestone_id: uuid.UUID, db: DB, ctx=requires(P.BILLING_WRITE)):
    return service.complete_milestone(db, ctx, milestone_id)


@router.post("/bookings/{booking_id}/mark-sold")
def mark_booking_sold(booking_id: uuid.UUID, db: DB, ctx=requires(P.SALES_APPROVE)):
    return service.mark_booking_sold(db, ctx, booking_id)


@router.get("/demand-notes", response_model=list[DemandNoteListOut])
def list_demand_notes(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_demand_notes(db, ctx)


@router.get("/demand-notes/{note_id}/pdf")
def export_demand_note_pdf(note_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    pdf_bytes, filename = service.export_demand_note_pdf(db, ctx, note_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/demand-notes/{note_id}/receipts", response_model=list[BuyerReceiptOut])
def list_receipts(note_id: uuid.UUID, db: DB, ctx=requires(P.SALES_READ)):
    return service.list_receipts(db, ctx, note_id)


@router.post("/demand-notes/{note_id}/receipts", response_model=BuyerReceiptOut, status_code=201)
def record_receipt(note_id: uuid.UUID, body: BuyerReceiptIn, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.record_receipt(db, ctx, note_id, body)


@router.post("/receipts/{receipt_id}/decision", response_model=BuyerReceiptOut)
def decide_receipt(receipt_id: uuid.UUID, body: BuyerReceiptDecision, db: DB, ctx=requires(P.SALES_APPROVE)):
    return service.decide_receipt(db, ctx, receipt_id, body)


@router.post("/brokers/{broker_id}/invite", response_model=BrokerOut)
def invite_broker_to_portal(broker_id: uuid.UUID, body: BrokerInviteIn, db: DB, ctx=requires(P.PARTNER_MANAGE)):
    return service.invite_broker_to_portal(db, ctx, broker_id, body)


@router.get("/commissions", response_model=list[CommissionOut])
def list_commissions(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_commissions(db, ctx)


@router.post("/commissions/{commission_id}/approve", response_model=CommissionOut)
def approve_commission(commission_id: uuid.UUID, db: DB, ctx=requires(P.PARTNER_MANAGE)):
    return service.approve_commission(db, ctx, commission_id)


@router.post("/commissions/{commission_id}/pay", response_model=CommissionOut)
def pay_commission(commission_id: uuid.UUID, body: CommissionPayIn, db: DB, ctx=requires(P.PARTNER_MANAGE)):
    return service.pay_commission(db, ctx, commission_id, body)
