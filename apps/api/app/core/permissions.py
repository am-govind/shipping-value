"""Permission catalogue and default tenant roles. Kept in sync with packages/domain/src/permissions.ts."""

from enum import StrEnum


class P(StrEnum):
    TENANT_MANAGE = "tenant.manage"
    USER_MANAGE = "user.manage"
    ROLE_MANAGE = "role.manage"
    AUDIT_READ = "audit.read"

    OWNER_READ = "owner.read"
    OWNER_WRITE = "owner.write"
    OWNER_VERIFY = "owner.verify"

    PROPERTY_READ = "property.read"
    PROPERTY_READ_ALL = "property.read_all"
    PROPERTY_WRITE = "property.write"
    PROPERTY_ASSIGN = "property.assign"
    PROPERTY_DELETE_REQUEST = "property.delete.request"
    PROPERTY_DELETE_REVIEW = "property.delete.review"
    PROPERTY_DELETE_APPROVE = "property.delete.approve"

    DEAL_READ = "deal.read"
    DEAL_READ_ALL = "deal.read_all"
    DEAL_WRITE = "deal.write"
    DEAL_ASSIGN = "deal.assign"
    DEAL_STAGE_MOVE = "deal.stage.move"
    DEAL_STAGE_SKIP = "deal.stage.skip"
    DEAL_CHECKLIST_BYPASS = "deal.checklist.bypass"
    DEAL_ACTIVE_OVERRIDE = "deal.active_override"

    DUE_DILIGENCE_REVIEW = "due_diligence.review"

    WORKFLOW_CONFIGURE = "workflow.configure"

    TASK_READ = "task.read"
    TASK_WRITE = "task.write"

    DOCUMENT_READ = "document.read"
    DOCUMENT_UPLOAD = "document.upload"
    DOCUMENT_REVIEW = "document.review"
    DOCUMENT_SENSITIVE_READ = "document.sensitive.read"
    DOCUMENT_SENSITIVE_UPLOAD = "document.sensitive.upload"
    DOCUMENT_GRANT = "document.grant"
    DOCUMENT_CONFIGURE = "document.configure"

    GEOMETRY_DRAFT = "geometry.draft"
    GEOMETRY_APPROVE = "geometry.approve"

    PAYMENT_READ = "payment.read"
    PAYMENT_WRITE = "payment.write"
    PAYMENT_APPROVE = "payment.approve"

    SITE_VISIT_READ = "site_visit.read"
    SITE_VISIT_WRITE = "site_visit.write"

    INVENTORY_READ = "inventory.read"
    INVENTORY_WRITE = "inventory.write"
    INVENTORY_APPROVE = "inventory.approve"

    SCORING_CONFIGURE = "scoring.configure"
    REPORT_READ = "report.read"
    GEOGRAPHY_MANAGE = "geography.manage"
    SALES_READ = "sales.read"
    SALES_WRITE = "sales.write"
    SALES_APPROVE = "sales.approve"
    BILLING_WRITE = "billing.write"
    BRANCH_MANAGE = "branch.manage"
    BRANCH_READ = "branch.read"
    INVENTORY_ASSIGN = "inventory.assign"
    PROJECT_WRITE = "project.write"
    CHAT_READ = "chat.read"
    CHAT_WRITE = "chat.write"
    PARTNER_PORTAL = "partner.portal"
    PARTNER_MANAGE = "partner.manage"
    WHATSAPP_READ = "whatsapp.read"
    WHATSAPP_WRITE = "whatsapp.write"
    WHATSAPP_ADMIN = "whatsapp.admin"


ALL_PERMISSIONS: frozenset[str] = frozenset(p.value for p in P)

_READ_CORE = {
    P.OWNER_READ, P.PROPERTY_READ, P.DEAL_READ, P.TASK_READ, P.DOCUMENT_READ,
    P.PAYMENT_READ, P.SITE_VISIT_READ, P.INVENTORY_READ, P.REPORT_READ, P.SALES_READ,
    P.CHAT_READ, P.CHAT_WRITE,
}

DEFAULT_ROLES: dict[str, dict] = {
    "tenant_admin": {
        "name": "Tenant administrator",
        "description": "Company superuser; configures branches, invites team members, sets workflow rules, and manages company settings.",
        "permissions": set(ALL_PERMISSIONS),
    },
    "broker": {
        "name": "Broker / Branch manager",
        "description": "Branch head; oversees all deals, site visits, tasks, and inventory for their assigned branch.",
        "permissions": _READ_CORE | {
            P.PROPERTY_READ_ALL, P.PROPERTY_DELETE_REQUEST, P.PROPERTY_DELETE_REVIEW, P.DEAL_READ_ALL, P.DEAL_WRITE, P.SALES_WRITE, P.SALES_APPROVE, P.INVENTORY_WRITE,
            P.INVENTORY_ASSIGN, P.SITE_VISIT_WRITE, P.TASK_WRITE, P.PAYMENT_READ, P.PAYMENT_WRITE,
            P.PAYMENT_APPROVE, P.BILLING_WRITE, P.BRANCH_READ, P.PARTNER_MANAGE, P.WHATSAPP_READ, P.WHATSAPP_WRITE,
        },
    },
    "channel_partner": {
        "name": "Channel Partner (External Broker)",
        "description": "External channel partner portal; submit attributed leads, browse available units, and track commission payouts.",
        "permissions": {P.PARTNER_PORTAL},
    },
    "salesperson": {
        "name": "Salesperson",
        "description": "Branch sales executive; sees and manages only their own deals, site visits, tasks, and assigned units.",
        "permissions": {P.PROPERTY_READ, P.PROPERTY_DELETE_REQUEST, P.SALES_READ, P.SALES_WRITE, P.DEAL_READ, P.DEAL_WRITE, P.INVENTORY_READ, P.SITE_VISIT_WRITE, P.TASK_READ, P.TASK_WRITE, P.BRANCH_READ, P.CHAT_READ, P.CHAT_WRITE, P.WHATSAPP_READ, P.WHATSAPP_WRITE},
    },
    "accounts": {
        "name": "Accounts / Finance",
        "description": "Branch billing officer; manages CLP demand notes, payment receipts, buyer collections, and milestone approvals.",
        "permissions": {P.PAYMENT_READ, P.PAYMENT_WRITE, P.PAYMENT_APPROVE, P.BILLING_WRITE, P.SALES_READ, P.BRANCH_READ, P.CHAT_READ, P.CHAT_WRITE, P.PARTNER_MANAGE},
    },
    "builder": {
        "name": "Builder / Construction",
        "description": "Project developer; converts closed land deals into projects, and manages construction-linked inventory.",
        "permissions": (_READ_CORE - {P.SALES_READ, P.PAYMENT_READ}) | {
            P.PROPERTY_READ_ALL, P.OWNER_WRITE, P.PROPERTY_WRITE, P.PROPERTY_DELETE_REQUEST, P.DEAL_READ_ALL, P.DEAL_WRITE, P.DEAL_STAGE_MOVE, P.TASK_WRITE,
            P.DOCUMENT_UPLOAD, P.DOCUMENT_SENSITIVE_UPLOAD, P.GEOMETRY_DRAFT, P.SITE_VISIT_WRITE,
            P.INVENTORY_READ, P.INVENTORY_WRITE, P.PROJECT_WRITE,
        },
    },
    "management": {
        "name": "Management",
        "description": "Executive leadership; cross-branch overview, deal stage bypasses, sensitive document access, and high-level approvals.",
        "permissions": _READ_CORE | {
            P.PROPERTY_READ_ALL, P.PROPERTY_DELETE_REQUEST, P.PROPERTY_DELETE_REVIEW, P.PROPERTY_DELETE_APPROVE, P.DEAL_READ_ALL, P.AUDIT_READ, P.DEAL_STAGE_SKIP, P.DEAL_ACTIVE_OVERRIDE,
            P.DEAL_CHECKLIST_BYPASS, P.DEAL_STAGE_MOVE, P.DEAL_ASSIGN, P.PROPERTY_ASSIGN, P.PAYMENT_APPROVE,
            P.INVENTORY_APPROVE, P.DOCUMENT_SENSITIVE_READ, P.SALES_APPROVE, P.BILLING_WRITE, P.WHATSAPP_READ, P.WHATSAPP_WRITE,
        },
    },
    "acquisition": {
        "name": "Acquisition specialist",
        "description": "Land sourcing lead; negotiates landowner deals, coordinates due diligence, and advances acquisition workflow stages.",
        "permissions": _READ_CORE | {
            P.OWNER_WRITE, P.PROPERTY_WRITE, P.PROPERTY_DELETE_REQUEST, P.DEAL_WRITE, P.DEAL_STAGE_MOVE, P.TASK_WRITE,
            P.DOCUMENT_UPLOAD, P.DOCUMENT_SENSITIVE_UPLOAD, P.GEOMETRY_DRAFT, P.SITE_VISIT_WRITE,
            P.INVENTORY_WRITE, P.SALES_WRITE,
        },
    },
    "legal_reviewer": {
        "name": "Legal reviewer",
        "description": "Legal counsel; verifies landowner title documents, handles legal due diligence checklists, and approves contracts.",
        "permissions": _READ_CORE | {
            P.OWNER_VERIFY, P.DUE_DILIGENCE_REVIEW, P.DOCUMENT_REVIEW, P.DOCUMENT_SENSITIVE_READ,
            P.GEOMETRY_APPROVE, P.TASK_WRITE,
        },
    },
    "technical_reviewer": {
        "name": "Technical reviewer",
        "description": "Civil / survey engineer; verifies GIS boundaries, site demarcation, zoning, and technical due diligence.",
        "permissions": _READ_CORE | {
            P.DUE_DILIGENCE_REVIEW, P.DOCUMENT_REVIEW, P.GEOMETRY_DRAFT, P.GEOMETRY_APPROVE, P.TASK_WRITE,
        },
    },
    "finance": {
        "name": "Finance (Acquisition payments)",
        "description": "Legacy role for land acquisition payouts; prefer 'Accounts / Finance' for buyer CLP billing.",
        "permissions": _READ_CORE | {
            P.PAYMENT_WRITE, P.PAYMENT_APPROVE, P.DOCUMENT_UPLOAD, P.DOCUMENT_SENSITIVE_READ,
            P.DOCUMENT_SENSITIVE_UPLOAD, P.SALES_READ, P.SALES_WRITE, P.SALES_APPROVE, P.BILLING_WRITE,
        },
    },
    "sales": {
        "name": "Sales (Generic / Unscoped)",
        "description": "Legacy role for general sales viewing; prefer 'Salesperson' for branch-isolated pipelines.",
        "permissions": _READ_CORE | {P.SALES_READ, P.SALES_WRITE, P.SITE_VISIT_WRITE, P.INVENTORY_READ, P.WHATSAPP_READ, P.WHATSAPP_WRITE},
    },
}
