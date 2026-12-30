"""Deep Deal Lifecycle & Checklist Governance interface."""

from app.modules.deals.service import (  # noqa: F401
    bypass_checklist,
    close,
    complete_checklist,
    reopen,
    stage_progress,
    stage_views,
    transition,
)
