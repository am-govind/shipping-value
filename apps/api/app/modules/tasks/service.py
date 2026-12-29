"""Deep domain module for tasks, assignments, and completion state."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import NotFound
from app.core.tenancy import get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.deals.access import get_visible_deal
from app.modules.identity.service import require_tenant_member
from app.modules.properties.access import get_visible_property
from app.modules.tasks.models import Task
from app.modules.tasks.schemas import TaskCreate, TaskUpdate


def create_task(session: Session, ctx: RequestContext, body: TaskCreate) -> Task:
    tenant_id = ctx.require_tenant()
    if body.assignee_id is not None:
        ctx.forbid_system_admin("assign tasks")
    if body.client_ref:
        existing = session.scalar(scoped(Task, ctx).where(Task.client_ref == body.client_ref))
        if existing:
            return existing
    if body.assignee_id:
        require_tenant_member(session, tenant_id, body.assignee_id, label="Assignee")
    property_id = body.property_id
    if body.deal_id:
        deal = get_visible_deal(session, body.deal_id, ctx)
        property_id = property_id or deal.property_id
    if property_id:
        get_visible_property(session, property_id, ctx)
    if body.site_visit_id:
        from app.modules.site_visits.models import SiteVisit

        get_scoped(session, SiteVisit, body.site_visit_id, ctx, label="Site visit")
    task = Task(
        tenant_id=tenant_id,
        branch_id=ctx.branch_id,
        created_by_id=ctx.user_id,
        **{**body.model_dump(), "property_id": property_id},
    )
    session.add(task)
    session.flush()
    audit.record(session, ctx, "task.created", "task", task.id, changes=audit.snapshot(task))
    return task


def update_task(session: Session, ctx: RequestContext, task_id: uuid.UUID, body: TaskUpdate) -> Task:
    task = get_scoped(session, Task, task_id, ctx, label="Task")
    changes = body.model_dump(exclude_unset=True)
    if "assignee_id" in changes and changes["assignee_id"] != task.assignee_id:
        ctx.forbid_system_admin("assign or reassign tasks")
    if changes.get("assignee_id"):
        require_tenant_member(session, ctx.require_tenant(), changes["assignee_id"], label="Assignee")
    before = audit.snapshot(task)
    for k, v in changes.items():
        setattr(task, k, v)
    if changes.get("status") == "done" and task.completed_at is None:
        task.completed_at = utcnow()
        task.completed_by_id = ctx.user_id
    elif "status" in changes and changes["status"] != "done":
        task.completed_at = None
        task.completed_by_id = None
    session.flush()
    audit.record_update(session, ctx, "task", task, before)
    return task
