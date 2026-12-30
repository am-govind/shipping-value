import uuid

from fastapi import APIRouter, Response

from app.core.deps import DB, TenantCtx, requires
from app.core.permissions import P
from app.modules.reporting import service

router = APIRouter(prefix="/reports", tags=["reporting"])


@router.get("/deals/{deal_id}/control-center")
def control_center(deal_id: uuid.UUID, db: DB, ctx=requires(P.DEAL_READ)):
    return service.control_center(db, ctx, deal_id)


@router.get("/pipeline")
def pipeline(db: DB, activation_id: uuid.UUID | None = None, assignee_id: uuid.UUID | None = None, ctx=requires(P.DEAL_READ)):
    return service.pipeline(db, ctx, activation_id=activation_id, assignee_id=assignee_id)


@router.get("/dashboard")
def dashboard(db: DB, ctx=requires(P.REPORT_READ)):
    return service.dashboard(db, ctx)


@router.get("/company-summary")
def company_summary(
    db: DB,
    time_range: str = "this_month",
    staff_id: uuid.UUID | None = None,
    source: str | None = None,
    primary_source: str | None = None,
    ctx=requires(P.REPORT_READ),
):
    return service.company_summary(
        db,
        ctx,
        time_range=time_range,
        staff_id=staff_id,
        source=source,
        primary_source=primary_source,
    )


@router.get("/company-summary.csv")
def company_summary_csv(
    db: DB,
    time_range: str = "this_month",
    staff_id: uuid.UUID | None = None,
    source: str | None = None,
    primary_source: str | None = None,
    ctx=requires(P.REPORT_READ),
):
    csv_bytes, filename = service.company_summary_csv(
        db,
        ctx,
        time_range=time_range,
        staff_id=staff_id,
        source=source,
        primary_source=primary_source,
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/priority-queue")
def priority_queue(db: DB, ctx: TenantCtx):
    return service.priority_queue(db, ctx)


@router.get("/map-layers")
def map_layers(db: DB, ctx=requires(P.PROPERTY_READ)):
    return service.map_layers(db, ctx)


@router.get("/deals/{deal_id}/investment-memo.pdf")
def export_deal_investment_memo_pdf(deal_id: uuid.UUID, db: DB, ctx=requires(P.DEAL_READ)):
    pdf_bytes, filename = service.investment_memo_pdf(db, ctx, deal_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/deals/{deal_id}/due-diligence.pdf")
def export_due_diligence_checklist_pdf(deal_id: uuid.UUID, db: DB, ctx=requires(P.DEAL_READ)):
    pdf_bytes, filename = service.due_diligence_checklist_pdf(db, ctx, deal_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
