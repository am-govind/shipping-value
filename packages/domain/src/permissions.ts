/** Mirrors apps/api/app/core/permissions.py. UI checks are advisory; the API is authoritative. */
export const P = {
  TENANT_MANAGE: "tenant.manage",
  USER_MANAGE: "user.manage",
  ROLE_MANAGE: "role.manage",
  AUDIT_READ: "audit.read",
  OWNER_READ: "owner.read",
  OWNER_WRITE: "owner.write",
  OWNER_VERIFY: "owner.verify",
  PROPERTY_READ: "property.read",
  PROPERTY_READ_ALL: "property.read_all",
  PROPERTY_WRITE: "property.write",
  PROPERTY_ASSIGN: "property.assign",
  PROPERTY_DELETE_REQUEST: "property.delete.request",
  PROPERTY_DELETE_REVIEW: "property.delete.review",
  PROPERTY_DELETE_APPROVE: "property.delete.approve",
  DEAL_READ: "deal.read",
  DEAL_READ_ALL: "deal.read_all",
  DEAL_WRITE: "deal.write",
  DEAL_ASSIGN: "deal.assign",
  DEAL_STAGE_MOVE: "deal.stage.move",
  DEAL_STAGE_SKIP: "deal.stage.skip",
  DEAL_CHECKLIST_BYPASS: "deal.checklist.bypass",
  DEAL_ACTIVE_OVERRIDE: "deal.active_override",
  DUE_DILIGENCE_REVIEW: "due_diligence.review",
  WORKFLOW_CONFIGURE: "workflow.configure",
  TASK_READ: "task.read",
  TASK_WRITE: "task.write",
  DOCUMENT_READ: "document.read",
  DOCUMENT_UPLOAD: "document.upload",
  DOCUMENT_REVIEW: "document.review",
  DOCUMENT_SENSITIVE_READ: "document.sensitive.read",
  DOCUMENT_SENSITIVE_UPLOAD: "document.sensitive.upload",
  DOCUMENT_GRANT: "document.grant",
  DOCUMENT_CONFIGURE: "document.configure",
  GEOMETRY_DRAFT: "geometry.draft",
  GEOMETRY_APPROVE: "geometry.approve",
  PAYMENT_READ: "payment.read",
  PAYMENT_WRITE: "payment.write",
  PAYMENT_APPROVE: "payment.approve",
  SITE_VISIT_READ: "site_visit.read",
  SITE_VISIT_WRITE: "site_visit.write",
  INVENTORY_READ: "inventory.read",
  INVENTORY_WRITE: "inventory.write",
  INVENTORY_APPROVE: "inventory.approve",
  SCORING_CONFIGURE: "scoring.configure",
  REPORT_READ: "report.read",
  GEOGRAPHY_MANAGE: "geography.manage",
  SALES_READ: "sales.read",
  SALES_WRITE: "sales.write",
  SALES_APPROVE: "sales.approve",
  BILLING_WRITE: "billing.write",
  BRANCH_MANAGE: "branch.manage",
  BRANCH_READ: "branch.read",
  INVENTORY_ASSIGN: "inventory.assign",
  PROJECT_WRITE: "project.write",
  CHAT_READ: "chat.read",
  CHAT_WRITE: "chat.write",
  PARTNER_PORTAL: "partner.portal",
  PARTNER_MANAGE: "partner.manage",
  WHATSAPP_READ: "whatsapp.read",
  WHATSAPP_WRITE: "whatsapp.write",
  WHATSAPP_ADMIN: "whatsapp.admin",
} as const;

export type Permission = (typeof P)[keyof typeof P];

export function can(permissions: readonly string[] | undefined, isSystemAdmin: boolean, p: Permission): boolean {
  return isSystemAdmin || (permissions ?? []).includes(p);
}

export type WorkspaceMode = "partner" | "accounts" | "sales" | "standard";
export type DashboardKind = "accounts" | "salesperson" | "builder" | "broker" | "standard";
export type SalesSurface = "inventory" | "projects" | "full";

export interface Capabilities {
  can: (p: Permission) => boolean;
  workspaceMode: WorkspaceMode;
  dashboardKind: DashboardKind;
  salesSurface: SalesSurface;
  isChannelPartnerOnly: boolean;
  isTenantAdmin: boolean;
  canViewSalesProjects: boolean;
  canViewSalesLeads: boolean;
  canReviewBranchReceipts: boolean;
}

export function capabilities(subject: {
  permissions?: readonly string[];
  is_system_admin?: boolean;
  role_keys?: readonly string[];
}): Capabilities {
  const roles = subject.role_keys ?? [];
  const isSystemAdmin = Boolean(subject.is_system_admin);
  const isTenantAdmin = roles.includes("tenant_admin");
  const isChannelPartnerOnly = roles.includes("channel_partner") && !isSystemAdmin && !isTenantAdmin;
  const isSalesperson = roles.includes("salesperson");
  const isBuilder = roles.includes("builder");
  const isBroker = roles.includes("broker");
  const isAccounts = roles.includes("accounts");

  let workspaceMode: WorkspaceMode = "standard";
  if (isChannelPartnerOnly) workspaceMode = "partner";
  else if (isAccounts) workspaceMode = "accounts";
  else if (isSalesperson || isBroker) workspaceMode = "sales";

  let dashboardKind: DashboardKind = "standard";
  if (isAccounts) dashboardKind = "accounts";
  else if (isSalesperson) dashboardKind = "salesperson";
  else if (isBuilder) dashboardKind = "builder";
  else if (isBroker) dashboardKind = "broker";

  let salesSurface: SalesSurface = "full";
  if (isSalesperson) salesSurface = "inventory";
  else if (isBuilder) salesSurface = "projects";

  const hasPermission = (p: Permission) => can(subject.permissions, isSystemAdmin, p);

  return {
    can: hasPermission,
    workspaceMode,
    dashboardKind,
    salesSurface,
    isChannelPartnerOnly,
    isTenantAdmin,
    canViewSalesProjects: isSalesperson || isBuilder || isBroker,
    canViewSalesLeads: isSalesperson && hasPermission(P.SALES_READ),
    canReviewBranchReceipts: isAccounts,
  };
}
