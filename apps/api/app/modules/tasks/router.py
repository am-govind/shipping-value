import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select

from app.core.deps import DB, requires
from app.core.pagination import Page, PageParams, paginate
from app.core.permissions import P
from app.core.tenancy import get_scoped, scoped
from app.modules.deals.access import visible_clause as deal_visible
from app.modules.deals.models import Deal
from app.modules.properties.access import visible_clause as prop_visible
from app.modules.properties.models import Property
from app.modules.tasks import service
from app.modules.tasks.models import Task
from app.modules.tasks.schemas import TaskCreate, TaskOut, TaskUpdate

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("", response_model=Page[TaskOut])
def list_tasks(
    db: DB,
    status: list[str] | None = Query(None),
    assignee_id: uuid.UUID | None = None,
    mine: bool = False,
    property_id: uuid.UUID | None = None,
    deal_id: uuid.UUID | None = None,
    site_visit_id: uuid.UUID | None = None,
    overdue: bool = False,
    due_before: date | None = None,
    page: PageParams = Depends(),
    ctx=requires(P.TASK_READ),
):
    stmt = scoped(Task, ctx)
    if status:
        stmt = stmt.where(Task.status.in_(status))
    if mine:
        stmt = stmt.where(Task.assignee_id == ctx.user_id)
    elif assignee_id:
        stmt = stmt.where(Task.assignee_id == assignee_id)
    for col, val in ((Task.property_id, property_id), (Task.deal_id, deal_id), (Task.site_visit_id, site_visit_id)):
        if val:
            stmt = stmt.where(col == val)
    if overdue:
        stmt = stmt.where(Task.due_date < date.today(), Task.status.in_(("open", "in_progress", "blocked")))
    if due_before:
        stmt = stmt.where(Task.due_date <= due_before)
    if not (ctx.has(P.DEAL_READ_ALL) or mine or assignee_id == ctx.user_id):
        # Salesperson: only tasks assigned to them or created by them — no deal/property expansion
        if "salesperson" in ctx.role_keys:
            stmt = stmt.where(
                or_(
                    Task.assignee_id == ctx.user_id,
                    Task.created_by_id == ctx.user_id,
                )
            )
        # Broker / accounts: tasks in their branch only (branch_filter already applied via scoped())
        elif ctx.role_keys.intersection({"broker", "accounts"}) and ctx.branch_id is not None:
            stmt = stmt.where(Task.branch_id == ctx.branch_id)
        else:
            stmt = stmt.where(
                or_(
                    Task.assignee_id == ctx.user_id,
                    Task.created_by_id == ctx.user_id,
                    Task.deal_id.in_(select(Deal.id).where(deal_visible(ctx))),
                    Task.property_id.in_(select(Property.id).where(prop_visible(ctx))),
                )
            )
    items, total = paginate(db, stmt.order_by(Task.due_date.is_(None), Task.due_date, Task.created_at.desc()), page)
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post("", response_model=TaskOut, status_code=201)
def create(body: TaskCreate, db: DB, ctx=requires(P.TASK_WRITE)):
    return service.create_task(db, ctx, body)


@router.get("/{task_id}", response_model=TaskOut)
def get_task(task_id: uuid.UUID, db: DB, ctx=requires(P.TASK_READ)):
    return get_scoped(db, Task, task_id, ctx, label="Task")


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(task_id: uuid.UUID, body: TaskUpdate, db: DB, ctx=requires(P.TASK_WRITE)):
    return service.update_task(db, ctx, task_id, body)
