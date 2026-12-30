import type {
  Agreement,
  AgreementCreate,
  AgreementUpdate,
  AuditEvent,
  Branch,
  BranchCreate,
  BranchUpdate,
  ChatDirectoryUser,
  ChatMessage,
  ChatRoom,
  ChecklistUpdate,
  CompanySummary,
  ControlCenter,
  CrmDocument,
  DDSummary,
  Dashboard,
  Deal,
  DealCreate,
  DealListItem,
  DealScore,
  DealStage,
  DealUpdate,
  DocumentClass,
  DocumentCompleteness,
  DueDiligenceCreate,
  DueDiligenceItem,
  DueDiligenceUpdate,
  Feature,
  FeatureCollection,
  FinancialSummary,
  IntegrationItem,
  IntegrationLogItem,
  InventoryAssignment,
  GeoJSONPolygon,
  GeoUnit,
  GeometryVersion,
  LeadImportError,
  LeadImportJob,
  LeadImportResult,
  MapPin,
  MapUpload,
  MatchCandidate,
  Me,
  NearbyFeature,
  NegotiationCreate,
  NegotiationEntry,
  Notification,
  OrganizationChart,
  Owner,
  OwnerContactCreate,
  OwnerCreate,
  OwnerUpdate,
  OwnershipSnapshot,
  OwnershipSummary,
  Page,
  ParcelFeatureProps,
  Payment,
  PaymentCreate,
  PaymentMilestone,
  PaymentMilestoneCreate,
  PaymentMilestoneUpdate,
  Pipeline,
  PlatformTenantAdmin,
  PriorityQueue,
  PriorityQueueItem,
  Property,
  PropertyCreate,
  PropertyOwner,
  PropertyOwnerCreate,
  PropertyUpdate,
  SalesBooking,
  SalesBroker,
  SalesBrokerCreate,
  SalesCallCreate,
  SalesCallLog,
  SalesCallsReport,
  SalesCommission,
  SalesDemandNote,
  SalesLead,
  SalesLeadActivity,
  SalesLeadActivityCreate,
  SalesLeadCreate,
  SalesLeadUpdate,
  SalesMilestone,
  SalesMilestoneCreate,
  SalesMilestoneUpdate,
  SalesProject,
  SalesProjectCreate,
  SalesProjectFromDeal,
  SalesReceipt,
  SalesReceiptCreate,
  SalesReservation,
  SalesReservationCreate,
  SalesStaffMember,
  SalesUnit,
  SalesUnitCreate,
  WhatsAppAccount,
  WhatsAppBillingSummary,
  WhatsAppBroadcast,
  WhatsAppConversation,
  WhatsAppFlow,
  WhatsAppFlowEdge,
  WhatsAppFlowNode,
  WhatsAppMessage,
  WhatsAppOverview,
  WhatsAppTemplate,
  WhatsAppTransaction,
  SiteData,
  SiteDetail,
  SiteRecord,
  SiteRevision,
  SiteVisit,
  SiteVisitCreate,
  SiteVisitDetail,
  SiteVisitMedia,
  SiteVisitNote,
  SiteVisitUpdate,
  StageTransition,
  SyncOp,
  SyncPull,
  SyncResult,
  Task,
  TaskCreate,
  TaskUpdate,
  Tenant,
  UserSummary,
  WorkflowActivation,
  WorkflowTemplate,
  WorkflowVersion,
} from "@landcrm/domain";

import { Http, type ClientOptions, type Query } from "./http";

export { ApiError, buildQuery } from "./http";
export type { ClientOptions, Query } from "./http";

type Body = Record<string, unknown>;
const V1 = "/api/v1";

export function createApiClient(opts: ClientOptions) {
  const http = new Http(opts);
  const v = (p: string) => `${V1}${p}`;

  return {
    http,
    auth: {
      loginUrl: (returnTo?: string, email?: string, prompt?: string) => http.url("/auth/login", { return_to: returnTo, email, prompt }),
      logout: () => http.post<{ end_session_url: string | null }>("/auth/logout"),
    },
    me: () => http.get<Me>(v("/me")),
    updateMe: (body: { display_name?: string | null; phone?: string | null }) => http.patch<Me>(v("/me"), body),
    permissions: () => http.get<string[]>(v("/permissions")),
    organizationChart: () => http.get<OrganizationChart>(v("/organization-chart")),
    branches: {
      list: () => http.get<Branch[]>(v("/branches")),
      create: (body: BranchCreate) => http.post<Branch>(v("/branches"), body),
      update: (id: string, body: BranchUpdate) => http.patch<Branch>(v(`/branches/${id}`), body),
      assignProperties: (id: string, property_ids: string[]) => http.post<{ updated: number }>(v(`/branches/${id}/properties`), { property_ids }),
      salespeople: (id: string) => http.get<{ membership_id: string; id: string; email: string | null; display_name: string | null }[]>(v(`/branches/${id}/salespeople`)),
      assignments: (branchId: string, userId: string) => http.get<InventoryAssignment[]>(v(`/branches/${branchId}/salespeople/${userId}/assignments`)),
      unitAssignments: (branchId: string, unitId: string) => http.get<InventoryAssignment[]>(v(`/branches/${branchId}/units/${unitId}/assignments`)),
      assign: (branchId: string, userId: string, unitId: string) => http.post<InventoryAssignment>(v(`/branches/${branchId}/salespeople/${userId}/assignments/${unitId}`)),
      unassign: (branchId: string, userId: string, unitId: string) => http.del(v(`/branches/${branchId}/salespeople/${userId}/assignments/${unitId}`)),
    },

    tenant: {
      get: () => http.get<Tenant>(v("/tenant")),
      updateSettings: (settings: Body) => http.patch(v("/tenant/settings"), { settings }),
      users: () => http.get<UserSummary[]>(v("/tenant/users")),
      members: () => http.get<{ membership_id: string; user: UserSummary; is_active: boolean; title: string | null; role_keys: string[]; role_ids?: string[]; branch_id: string | null; reports_to_id?: string | null; reports_to_name?: string | null; direct_reports_count?: number }[]>(v("/tenant/members")),
      createMember: (body: Body) => http.post<{ membership_id: string; user: UserSummary; is_active: boolean; title: string | null; role_keys: string[]; role_ids?: string[]; branch_id: string | null; reports_to_id?: string | null; reports_to_name?: string | null; direct_reports_count?: number }>(v("/tenant/members"), body),
      updateMember: (id: string, body: Body) => http.patch(v(`/tenant/members/${id}`), body),
      deleteMember: (id: string) => http.del<void>(v(`/tenant/members/${id}`)),
      invitations: () => http.get<{ id: string; email: string; role_keys: string[]; branch_id: string | null; accepted_at: string | null; created_at: string }[]>(v("/tenant/invitations")),
      emailStatus: () => http.get<{ configured: boolean; provider: string }>(v("/tenant/email-status")),
      invite: (email: string, role_keys: string[], branch_id?: string | null) => http.post<{ id: string; email: string; email_queued: boolean }>(v("/tenant/invitations"), { email, role_keys, branch_id }),
      roles: () => http.get<{ id: string; key: string; name: string; description: string | null; is_builtin: boolean; permissions: string[] }[]>(v("/tenant/roles")),
      createRole: (body: Body) => http.post(v("/tenant/roles"), body),
      updateRole: (id: string, body: Body) => http.put(v(`/tenant/roles/${id}`), body),
    },

    admin: {
      tenants: () => http.get<Tenant[]>(v("/admin/tenants")),
      createTenant: (body: { name: string; slug: string; country_code?: string; default_currency?: string; admin_email?: string }) =>
        http.post<Tenant>(v("/admin/tenants"), body),
      setTenantActive: (tenantId: string, is_active: boolean) =>
        http.patch<Tenant>(v(`/admin/tenants/${tenantId}/status`), { is_active }),
      setTenantFeatures: (tenantId: string, features: Record<string, boolean>) =>
        http.patch<Tenant>(v(`/admin/tenants/${tenantId}/features`), { features }),
      tenantAdministrators: () => http.get<PlatformTenantAdmin[]>(v("/admin/tenant-administrators")),
      inviteTenantAdministrator: (tenantId: string, email: string) =>
        http.post<PlatformTenantAdmin>(v(`/admin/tenants/${tenantId}/administrators`), { email }),
      cancelTenantAdministratorInvitation: (invitationId: string) =>
        http.del(v(`/admin/tenant-administrator-invitations/${invitationId}`)),
      updateTenantAdministrator: (membershipId: string, is_tenant_admin: boolean) =>
        http.patch<PlatformTenantAdmin>(v(`/admin/tenant-administrators/${membershipId}`), { is_tenant_admin }),
    },

    audit: (q: Query) => http.get<Page<AuditEvent>>(v("/audit"), q),
    geo: {
      list: (q: Query) => http.get<GeoUnit[]>(v("/geo-units"), q),
      create: (body: Body) => http.post<GeoUnit>(v("/geo-units"), body),
    },

    owners: {
      list: (q?: Query) => http.get<Page<Owner>>(v("/owners"), q),
      get: (id: string) => http.get<Owner>(v(`/owners/${id}`)),
      create: (body: OwnerCreate) => http.post<Owner>(v("/owners"), body),
      update: (id: string, body: OwnerUpdate) => http.patch<Owner>(v(`/owners/${id}`), body),
      verify: (id: string, status: string, note?: string) => http.post<Owner>(v(`/owners/${id}/verification`), { status, note }),
      addContact: (id: string, body: OwnerContactCreate) => http.post(v(`/owners/${id}/contacts`), body),
      removeContact: (id: string, contactId: string) => http.del(v(`/owners/${id}/contacts/${contactId}`)),
    },

    properties: {
      list: (q?: Query) => http.get<Page<Property>>(v("/properties"), q),
      get: (id: string) => http.get<Property>(v(`/properties/${id}`)),
      create: (body: PropertyCreate) => http.post<Property>(v("/properties"), body),
      update: (id: string, body: PropertyUpdate) => http.patch<Property>(v(`/properties/${id}`), body),
      mapPins: (q?: Query) => http.get<MapPin[]>(v("/properties/map-pins"), q),
      owners: (id: string, includeHistory = false) => http.get<PropertyOwner[]>(v(`/properties/${id}/owners`), { include_history: includeHistory }),
      ownershipSummary: (id: string) => http.get<OwnershipSummary>(v(`/properties/${id}/ownership-summary`)),
      addOwner: (id: string, body: PropertyOwnerCreate) => http.post<PropertyOwner>(v(`/properties/${id}/owners`), body),
      endOwner: (id: string, poId: string, reason: string, valid_to?: string) => http.post(v(`/properties/${id}/owners/${poId}/end`), { reason, valid_to }),
      verifyOwner: (id: string, poId: string, status: string, note?: string) => http.post(v(`/properties/${id}/owners/${poId}/verification`), { status, note }),
      assignments: (id: string) => http.get<{ id: string; user_id: string; role: string }[]>(v(`/properties/${id}/assignments`)),
      assign: (id: string, user_id: string, role = "member") => http.post(v(`/properties/${id}/assignments`), { user_id, role }),
      unassign: (id: string, userId: string) => http.del(v(`/properties/${id}/assignments/${userId}`)),
      requestDeletion: (id: string, reason: string) => http.post<Property>(v(`/properties/${id}/request-deletion`), { reason }),
      escalateDeletion: (id: string, notes?: string) => http.post<Property>(v(`/properties/${id}/escalate-deletion`), { notes }),
      cancelDeletion: (id: string, reason?: string) => http.post<Property>(v(`/properties/${id}/cancel-deletion`), reason ? { reason } : {}),
      approveDeletion: (id: string, notes?: string) => http.post<Property>(v(`/properties/${id}/approve-deletion`), { notes }),
      rejectDeletion: (id: string, reason: string) => http.post<Property>(v(`/properties/${id}/reject-deletion`), { reason }),
    },

    workflows: {
      templates: () => http.get<WorkflowTemplate[]>(v("/workflow-templates")),
      version: (id: string) => http.get<WorkflowVersion>(v(`/workflow-versions/${id}`)),
      activations: () => http.get<WorkflowActivation[]>(v("/workflow-activations")),
      activate: (body: Body) => http.post<WorkflowActivation>(v("/workflow-activations"), body),
      updateActivation: (id: string, body: Body) => http.patch<WorkflowActivation>(v(`/workflow-activations/${id}`), body),
      admin: {
        createTemplate: (body: Body) => http.post<WorkflowTemplate>(v("/admin/workflow-templates"), body),
        createVersion: (templateId: string, body: Body) => http.post<WorkflowVersion>(v(`/admin/workflow-templates/${templateId}/versions`), body),
        updateDraft: (versionId: string, body: Body) => http.put<WorkflowVersion>(v(`/admin/workflow-versions/${versionId}`), body),
        publish: (versionId: string) => http.post<WorkflowVersion>(v(`/admin/workflow-versions/${versionId}/publish`)),
        retire: (versionId: string) => http.post<WorkflowVersion>(v(`/admin/workflow-versions/${versionId}/retire`)),
      },
    },

    deals: {
      list: (q?: Query) => http.get<Page<DealListItem>>(v("/deals"), q),
      get: (id: string) => http.get<Deal>(v(`/deals/${id}`)),
      create: (body: DealCreate) => http.post<Deal>(v("/deals"), body),
      update: (id: string, body: DealUpdate) => http.patch<Deal>(v(`/deals/${id}`), body),
      stages: (id: string) => http.get<DealStage[]>(v(`/deals/${id}/stages`)),
      transition: (id: string, body: { target_stage_key: string; reason?: string; bypass_incomplete_checklist?: boolean }) =>
        http.post<Deal>(v(`/deals/${id}/transitions`), body),
      transitions: (id: string) => http.get<StageTransition[]>(v(`/deals/${id}/transitions`)),
      close: (id: string, outcome: string, reason: string) => http.post<Deal>(v(`/deals/${id}/close`), { outcome, reason }),
      reopen: (id: string, reason: string, override_active_deal = false) => http.post<Deal>(v(`/deals/${id}/reopen`), { reason, override_active_deal }),
      updateChecklist: (id: string, itemId: string, body: ChecklistUpdate) => http.patch<DealStage[]>(v(`/deals/${id}/checklist/${itemId}`), body),
      bypassChecklist: (id: string, itemId: string, reason: string) => http.post<DealStage[]>(v(`/deals/${id}/checklist/${itemId}/bypass`), { reason }),
      assignments: (id: string) => http.get<{ id: string; user_id: string; role: string }[]>(v(`/deals/${id}/assignments`)),
      assign: (id: string, user_id: string, role = "member") => http.post(v(`/deals/${id}/assignments`), { user_id, role }),
      unassign: (id: string, userId: string) => http.del(v(`/deals/${id}/assignments/${userId}`)),
      snapshots: (id: string) => http.get<OwnershipSnapshot[]>(v(`/deals/${id}/ownership-snapshots`)),
      confirmOwnership: (id: string, note?: string) => http.post<OwnershipSnapshot>(v(`/deals/${id}/ownership-snapshots`), { note }),
      dueDiligence: (id: string) => http.get<DueDiligenceItem[]>(v(`/deals/${id}/due-diligence`)),
      dueDiligenceSummary: (id: string) => http.get<DDSummary[]>(v(`/deals/${id}/due-diligence/summary`)),
      createDD: (id: string, body: DueDiligenceCreate) => http.post<DueDiligenceItem>(v(`/deals/${id}/due-diligence`), body),
      updateDD: (id: string, itemId: string, body: DueDiligenceUpdate) => http.patch<DueDiligenceItem>(v(`/deals/${id}/due-diligence/${itemId}`), body),
      negotiations: (id: string) => http.get<NegotiationEntry[]>(v(`/deals/${id}/negotiations`)),
      addNegotiation: (id: string, body: NegotiationCreate) => http.post<NegotiationEntry>(v(`/deals/${id}/negotiations`), body),
      agreements: (id: string) => http.get<Agreement[]>(v(`/deals/${id}/agreements`)),
      createAgreement: (id: string, body: AgreementCreate) => http.post<Agreement>(v(`/deals/${id}/agreements`), body),
      updateAgreement: (id: string, agreementId: string, body: AgreementUpdate) => http.patch<Agreement>(v(`/deals/${id}/agreements/${agreementId}`), body),
      audit: (id: string) => http.get<{ id: string; action: string; actor_id: string | null; changes: Record<string, unknown>; metadata: Record<string, unknown>; occurred_at: string }[]>(v(`/deals/${id}/audit`)),
      score: (id: string) => http.get<DealScore | null>(v(`/deals/${id}/score`)),
      computeScore: (id: string) => http.post<DealScore>(v(`/deals/${id}/score`)),
      financials: (id: string) => http.get<FinancialSummary>(v(`/deals/${id}/financials`)),
      milestones: (id: string) => http.get<PaymentMilestone[]>(v(`/deals/${id}/payment-milestones`)),
      createMilestone: (id: string, body: PaymentMilestoneCreate) => http.post<PaymentMilestone>(v(`/deals/${id}/payment-milestones`), body),
      updateMilestone: (id: string, mId: string, body: PaymentMilestoneUpdate) => http.patch<PaymentMilestone>(v(`/deals/${id}/payment-milestones/${mId}`), body),
      decideMilestone: (id: string, mId: string, decision: string, note?: string) => http.post<PaymentMilestone>(v(`/deals/${id}/payment-milestones/${mId}/decision`), { decision, note }),
      cancelMilestone: (id: string, mId: string, reason: string) => http.post<PaymentMilestone>(v(`/deals/${id}/payment-milestones/${mId}/cancel`), { reason }),
      payments: (id: string) => http.get<Payment[]>(v(`/deals/${id}/payments`)),
      recordPayment: (id: string, body: PaymentCreate) => http.post<Payment>(v(`/deals/${id}/payments`), body),
      decidePayment: (id: string, pId: string, decision: string, note?: string) => http.post<Payment>(v(`/deals/${id}/payments/${pId}/decision`), { decision, note }),
      reversePayment: (id: string, pId: string, reason: string) => http.post<Payment>(v(`/deals/${id}/payments/${pId}/reverse`), { reason }),
    },

    tasks: {
      list: (q?: Query) => http.get<Page<Task>>(v("/tasks"), q),
      create: (body: TaskCreate) => http.post<Task>(v("/tasks"), body),
      update: (id: string, body: TaskUpdate) => http.patch<Task>(v(`/tasks/${id}`), body),
    },

    documents: {
      classes: () => http.get<DocumentClass[]>(v("/document-classes")),
      createClass: (body: Body) => http.post<DocumentClass>(v("/document-classes"), body),
      rules: () => http.get<{ id: string; scope: string; class_id: string; land_types: string[]; is_active: boolean; document_class: DocumentClass }[]>(v("/required-document-rules")),
      createRule: (body: Body) => http.post(v("/required-document-rules"), body),
      deactivateRule: (id: string) => http.del(v(`/required-document-rules/${id}`)),
      list: (q?: Query) => http.get<Page<CrmDocument>>(v("/documents"), q),
      get: (id: string) => http.get<CrmDocument>(v(`/documents/${id}`)),
      upload: (form: FormData) => http.upload<CrmDocument>(v("/documents"), form),
      update: (id: string, body: Body) => http.patch<CrmDocument>(v(`/documents/${id}`), body),
      addVersion: (id: string, form: FormData) => http.upload<CrmDocument>(v(`/documents/${id}/versions`), form),
      downloadUrl: (id: string, versionNo: number) => http.downloadUrl(v(`/documents/${id}/versions/${versionNo}/download`)),
      review: (id: string, decision: string, note?: string) => http.post<CrmDocument>(v(`/documents/${id}/review`), { decision, note }),
      reviews: (id: string) => http.get<{ id: string; decision: string; note: string | null; reviewer_id: string; reviewed_at: string }[]>(v(`/documents/${id}/reviews`)),
      grants: (id: string) => http.get<{ id: string; user_id: string; reason: string; expires_at: string | null; revoked_at: string | null }[]>(v(`/documents/${id}/grants`)),
      grant: (id: string, body: Body) => http.post(v(`/documents/${id}/grants`), body),
      revoke: (id: string, userId: string) => http.del(v(`/documents/${id}/grants/${userId}`)),
      completeness: (q: { property_id?: string; deal_id?: string }) => http.get<DocumentCompleteness>(v("/documents/completeness"), q),
    },

    maps: {
      uploads: (propertyId: string) => http.get<MapUpload[]>(v(`/properties/${propertyId}/map-uploads`)),
      upload: (propertyId: string, form: FormData) => http.upload<MapUpload>(v(`/properties/${propertyId}/map-uploads`), form),
      uploadFileUrl: (uploadId: string) => http.downloadUrl(v(`/map-uploads/${uploadId}/file`)),
      reprocess: (uploadId: string) => http.post<MapUpload>(v(`/map-uploads/${uploadId}/reprocess`)),
      geometries: (propertyId: string) => http.get<GeometryVersion[]>(v(`/properties/${propertyId}/geometries`)),
      activeGeometry: (propertyId: string) => http.get<Feature>(v(`/properties/${propertyId}/geometry/active`)),
      createGeometry: (propertyId: string, body: Body) => http.post<GeometryVersion>(v(`/properties/${propertyId}/geometries`), body),
      submit: (id: string) => http.post<GeometryVersion>(v(`/geometries/${id}/submit`)),
      approve: (id: string, note?: string) => http.post<GeometryVersion>(v(`/geometries/${id}/approve`), { note }),
      reject: (id: string, note: string) => http.post<GeometryVersion>(v(`/geometries/${id}/reject`), { note }),
      nearby: (propertyId: string) => http.get<NearbyFeature[]>(v(`/properties/${propertyId}/nearby`)),
      refreshNearby: (propertyId: string) => http.post(v(`/properties/${propertyId}/nearby/refresh`)),
      geocode: async (q: string, limit = 6): Promise<{ label: string; latitude: number; longitude: number; source: string }[]> => {
        try {
          const hits = await http.get<{ label: string; latitude: number; longitude: number; source: string }[]>(v("/geocode"), { q, limit });
          if (hits.length > 0) return hits.slice(0, limit);
        } catch {
          // Fall through to Nominatim when backend geocode is unavailable
        }
        const data = await http.fetchJson<{ display_name: string; lat: string; lon: string }[]>(
          `https://nominatim.openstreetmap.org/search?format=json&limit=${limit}&q=${encodeURIComponent(q)}`,
        );
        return data.map((d) => ({
          label: d.display_name,
          latitude: Number(d.lat),
          longitude: Number(d.lon),
          source: "nominatim",
        }));
      },
    },

    siteVisits: {
      list: (q?: Query) => http.get<Page<SiteVisit>>(v("/site-visits"), q),
      get: (id: string) => http.get<SiteVisitDetail>(v(`/site-visits/${id}`)),
      create: (body: SiteVisitCreate) => http.post<SiteVisitDetail>(v("/site-visits"), body),
      update: (id: string, body: SiteVisitUpdate) => http.patch<SiteVisitDetail>(v(`/site-visits/${id}`), body),
      checkIn: (id: string, body: Body) => http.post<SiteVisitDetail>(v(`/site-visits/${id}/check-in`), body),
      checkOut: (id: string, body: Body) => http.post<SiteVisitDetail>(v(`/site-visits/${id}/check-out`), body),
      addNote: (id: string, body: Body) => http.post<SiteVisitNote>(v(`/site-visits/${id}/notes`), body),
      uploadMedia: (id: string, form: FormData) => http.upload<SiteVisitMedia>(v(`/site-visits/${id}/media`), form),
      mediaUrl: (id: string, mediaId: string) => http.downloadUrl(v(`/site-visits/${id}/media/${mediaId}/file`)),
      followUp: (id: string, body: TaskCreate) => http.post<Task>(v(`/site-visits/${id}/follow-up-tasks`), body),
    },

    inventory: {
      nextSiteId: () => http.get<{ site_code: string }>(v("/inventory/next-site-id")),
      matches: (data: SiteData, exclude_site_id?: string) => http.post<MatchCandidate[]>(v("/inventory/match-suggestions"), { data, exclude_site_id }),
      search: (q?: Query) => http.get<Page<SiteRecord>>(v("/inventory/sites"), q),
      get: (id: string) => http.get<SiteDetail>(v(`/inventory/sites/${id}`)),
      create: (body: { confirmed_site_code: string; confirmed_new: true; considered_candidates: string[]; data: SiteData; change_note?: string }) =>
        http.post<SiteDetail>(v("/inventory/sites"), body),
      proposeRevision: (id: string, body: { data: SiteData; change_note: string; considered_candidates?: string[] }) =>
        http.post<SiteDetail>(v(`/inventory/sites/${id}/revisions`), body),
      queue: (status = "pending") => http.get<SiteRevision[]>(v("/inventory/revisions"), { status }),
      approve: (revisionId: string, note?: string) => http.post<SiteDetail>(v(`/inventory/revisions/${revisionId}/approve`), { note }),
      reject: (revisionId: string, note: string) => http.post<SiteDetail>(v(`/inventory/revisions/${revisionId}/reject`), { note }),
      assign: (siteId: string, user_id: string | null) => http.post<SiteDetail>(v(`/inventory/sites/${siteId}/assign`), { user_id }),
    },

    sales: {
      projects: () => http.get<SalesProject[]>(v("/sales/projects")),
      createProject: (body: SalesProjectCreate) => http.post<SalesProject>(v("/sales/projects"), body),
      convertDeal: (dealId: string, body: SalesProjectFromDeal) => http.post<SalesProject>(v(`/sales/projects/from-deals/${dealId}`), body),
      units: (projectId: string) => http.get<SalesUnit[]>(v(`/sales/projects/${projectId}/units`)),
      createUnit: (projectId: string, body: SalesUnitCreate) => http.post<SalesUnit>(v(`/sales/projects/${projectId}/units`), body),
      brokers: () => http.get<SalesBroker[]>(v("/sales/brokers")),
      createBroker: (body: SalesBrokerCreate) => http.post<SalesBroker>(v("/sales/brokers"), body),
      inviteBroker: (brokerId: string, email?: string) => http.post<SalesBroker>(v(`/sales/brokers/${brokerId}/invite`), { email }),
      commissions: () => http.get<SalesCommission[]>(v("/sales/commissions")),
      approveCommission: (id: string) => http.post<SalesCommission>(v(`/sales/commissions/${id}/approve`)),
      payCommission: (id: string, payout_reference: string) => http.post<SalesCommission>(v(`/sales/commissions/${id}/pay`), { payout_reference }),
      leads: () => http.get<SalesLead[]>(v("/sales/leads")),
      lead: (id: string) => http.get<SalesLead>(v(`/sales/leads/${id}`)),
      createLead: (body: SalesLeadCreate) => http.post<SalesLead>(v("/sales/leads"), body),
      updateLead: (id: string, body: SalesLeadUpdate) => http.patch<SalesLead>(v(`/sales/leads/${id}`), body),
      staff: () => http.get<SalesStaffMember[]>(v("/sales/staff")),
      calls: (q?: Query) => http.get<SalesCallsReport>(v("/sales/calls"), q),
      createCall: (body: SalesCallCreate) => http.post<SalesCallLog>(v("/sales/calls"), body),
      leadActivities: (leadId: string) => http.get<SalesLeadActivity[]>(v(`/sales/leads/${leadId}/activities`)),
      createLeadActivity: (leadId: string, body: SalesLeadActivityCreate) => http.post<SalesLeadActivity>(v(`/sales/leads/${leadId}/activities`), body),
      importLeads: (form: FormData) => http.upload<LeadImportJob>(v("/sales/leads/import"), form),
      leadImports: () => http.get<LeadImportJob[]>(v("/sales/leads/imports")),
      leadImport: (jobId: string) => http.get<LeadImportJob>(v(`/sales/leads/imports/${jobId}`)),
      reservations: () => http.get<SalesReservation[]>(v("/sales/reservations")),
      bookings: () => http.get<SalesBooking[]>(v("/sales/bookings")),
      reserve: (unitId: string, body: SalesReservationCreate) => http.post<SalesReservation>(v(`/sales/units/${unitId}/reservations`), body),
      decideReservation: (id: string, approve: boolean) => http.post<SalesReservation>(v(`/sales/reservations/${id}/decision`), { approve }),
      markSold: (id: string) => http.post(v(`/sales/bookings/${id}/mark-sold`)),
      milestones: (projectId: string) => http.get<SalesMilestone[]>(v(`/sales/projects/${projectId}/milestones`)),
      createMilestone: (projectId: string, body: SalesMilestoneCreate) => http.post<SalesMilestone>(v(`/sales/projects/${projectId}/milestones`), body),
      updateMilestone: (projectId: string, id: string, body: SalesMilestoneUpdate) => http.patch<SalesMilestone>(v(`/sales/projects/${projectId}/milestones/${id}`), body),
      completeMilestone: (id: string) => http.post<SalesDemandNote[]>(v(`/sales/milestones/${id}/complete`)),
      demandNotes: () => http.get<SalesDemandNote[]>(v("/sales/demand-notes")),
      demandNotePdfUrl: (noteId: string) => http.downloadUrl(v(`/sales/demand-notes/${noteId}/pdf`)),
      receipts: (noteId: string) => http.get<SalesReceipt[]>(v(`/sales/demand-notes/${noteId}/receipts`)),
      recordReceipt: (noteId: string, body: SalesReceiptCreate) => http.post<SalesReceipt>(v(`/sales/demand-notes/${noteId}/receipts`), body),
      decideReceipt: (id: string, approve: boolean, note?: string) => http.post<SalesReceipt>(v(`/sales/receipts/${id}/decision`), { approve, note }),
    },

    scoring: {
      factors: () => http.get<{ key: string; label: string }[]>(v("/scoring/factors")),
      model: () => http.get<{ id: string; name: string; is_active: boolean; factors: { key: string; weight: number; params: Record<string, unknown> }[] }>(v("/scoring/model")),
      updateModel: (body: Body) => http.put(v("/scoring/model"), body),
    },

    partner: {
      me: () => http.get<SalesBroker>(v("/partner/me")),
      projects: () => http.get<SalesProject[]>(v("/partner/projects")),
      units: (projectId: string) => http.get<SalesUnit[]>(v(`/partner/projects/${projectId}/units`)),
      leads: () => http.get<SalesLead[]>(v("/partner/leads")),
      submitLead: (body: { name: string; email?: string; phone?: string; project_id?: string; notes?: string }) =>
        http.post<SalesLead>(v("/partner/leads"), body),
      updateLead: (
        leadId: string,
        body: { name?: string; email?: string | null; phone?: string | null; project_id?: string | null; notes?: string | null },
      ) => http.patch<SalesLead>(v(`/partner/leads/${leadId}`), body),
      commissions: () => http.get<SalesCommission[]>(v("/partner/commissions")),
    },

    reports: {
      controlCenter: (dealId: string) => http.get<ControlCenter>(v(`/reports/deals/${dealId}/control-center`)),
      investmentMemoPdfUrl: (dealId: string) => http.downloadUrl(v(`/reports/deals/${dealId}/investment-memo.pdf`)),
      dueDiligencePdfUrl: (dealId: string) => http.downloadUrl(v(`/reports/deals/${dealId}/due-diligence.pdf`)),
      pipeline: (q?: Query) => http.get<Pipeline>(v("/reports/pipeline"), q),
      dashboard: () => http.get<Dashboard>(v("/reports/dashboard")),
      companySummary: (q?: Query) => http.get<CompanySummary>(v("/reports/company-summary"), q),
      companySummaryCsvUrl: (q?: Query) => {
        const params = new URLSearchParams();
        if (q) {
          Object.entries(q).forEach(([k, val]) => {
            if (val !== undefined && val !== null && val !== "") params.set(k, String(val));
          });
        }
        const qs = params.toString();
        return http.downloadUrl(v(`/reports/company-summary.csv${qs ? `?${qs}` : ""}`));
      },
      priorityQueue: () => http.get<PriorityQueue>(v("/reports/priority-queue")),
      mapLayers: () => http.get<FeatureCollection<ParcelFeatureProps>>(v("/reports/map-layers")),
    },

    notifications: {
      list: (q?: Query) => http.get<Page<Notification>>(v("/notifications"), q),
      read: (id: string) => http.post(v(`/notifications/${id}/read`)),
      readAll: () => http.post(v("/notifications/read-all")),
      registerDevice: (token: string, platform: "ios" | "android" | "web") => http.post(v("/devices"), { token, platform }),
      unregisterDevice: (token: string) => http.del(v(`/devices/${encodeURIComponent(token)}`)),
    },

    chat: {
      directory: () => http.get<ChatDirectoryUser[]>(v("/chat/directory")),
      rooms: () => http.get<ChatRoom[]>(v("/chat/rooms")),
      createDirect: (user_id: string) => http.post<ChatRoom>(v("/chat/rooms/direct"), { user_id }),
      openDealRoom: (deal_id: string) => http.post<ChatRoom>(v("/chat/rooms/deal"), { deal_id }),
      createGroup: (body: { name: string; member_ids: string[]; branch_id?: string | null; deal_id?: string | null }) =>
        http.post<ChatRoom>(v("/chat/rooms"), body),
      messages: (roomId: string, limit = 80, beforeId?: string) =>
        http.get<ChatMessage[]>(v(`/chat/rooms/${roomId}/messages`), { limit, before_id: beforeId }),
      sendMessage: (roomId: string, body: string) => http.post<ChatMessage>(v(`/chat/rooms/${roomId}/messages`), { body }),
      uploadAttachment: (roomId: string, form: FormData) => http.upload<ChatMessage>(v(`/chat/rooms/${roomId}/attachments`), form),
      attachmentUrl: (attachmentId: string) => http.downloadUrl(v(`/chat/attachments/${attachmentId}/file`)),
      markRead: (roomId: string) => http.post(v(`/chat/rooms/${roomId}/read`)),
      wsTicket: () => http.post<{ ticket: string; expires_in_seconds: number }>(v("/chat/ws-ticket")),
      wsUrl: (ticket: string) => http.url(v("/ws/chat"), { ticket }).replace(/^http/, "ws"),
    },

    sync: {
      push: (ops: SyncOp[]) => http.post<SyncResult[]>(v("/sync/push"), { ops }),
      pull: (since?: string) => http.get<SyncPull>(v("/sync/pull"), { since }),
    },

    whatsapp: {
      overview: (days = 7) => http.get<WhatsAppOverview>(v("/whatsapp/overview"), { days }),
      profile: () => http.get<WhatsAppAccount>(v("/whatsapp/profile")),
      updateProfile: (body: Body) => http.put<WhatsAppAccount>(v("/whatsapp/profile"), body),
      templates: (q?: Query) => http.get<WhatsAppTemplate[]>(v("/whatsapp/templates"), q),
      createTemplate: (body: Body) => http.post<WhatsAppTemplate>(v("/whatsapp/templates"), body),
      syncTemplates: () => http.post<{ synced: number; total: number }>(v("/whatsapp/templates/sync"), {}),
      deleteTemplate: (id: string) => http.del(v(`/whatsapp/templates/${id}`)),
      conversations: () => http.get<WhatsAppConversation[]>(v("/whatsapp/conversations")),
      startConversation: (body: { phone: string; contact_name?: string; lead_id?: string }) =>
        http.post<WhatsAppConversation>(v("/whatsapp/conversations/start"), body),
      messages: (convId: string) => http.get<WhatsAppMessage[]>(v(`/whatsapp/conversations/${convId}/messages`)),
      sendMessage: (convId: string, body: { body?: string; template_id?: string; variables?: string[] }) =>
        http.post<WhatsAppMessage>(v(`/whatsapp/conversations/${convId}/messages`), body),
      broadcasts: (q?: Query) => http.get<WhatsAppBroadcast[]>(v("/whatsapp/broadcasts"), q),
      estimateBroadcast: (template_id: string, recipient_count: number) =>
        http.post<{ unit_cost: string; recipient_count: number; estimated_cost: string; currency: string }>(
          v("/whatsapp/broadcasts/estimate"),
          { template_id, recipient_count },
        ),
      createBroadcast: (body: Body) => http.post<WhatsAppBroadcast>(v("/whatsapp/broadcasts"), body),
      sendBroadcast: (id: string) => http.post<WhatsAppBroadcast>(v(`/whatsapp/broadcasts/${id}/send`), {}),
      flows: (q?: Query) => http.get<WhatsAppFlow[]>(v("/whatsapp/flows"), q),
      getFlow: (id: string) => http.get<WhatsAppFlow>(v(`/whatsapp/flows/${id}`)),
      createFlow: (body: Body) => http.post<WhatsAppFlow>(v("/whatsapp/flows"), body),
      updateFlow: (id: string, body: Body) => http.patch<WhatsAppFlow>(v(`/whatsapp/flows/${id}`), body),
      deleteFlow: (id: string) => http.del(v(`/whatsapp/flows/${id}`)),
      generateFlow: (description: string, preset?: string) =>
        http.post<{ name: string; nodes: WhatsAppFlowNode[]; edges: WhatsAppFlowEdge[]; summary: string }>(
          v("/whatsapp/flows/generate-from-text"),
          { description, preset },
        ),
      simulateFlow: (id: string, message: string, session_state: Record<string, unknown>) =>
        http.post<{
          replies: { type: string; text: string; buttons?: string[]; items?: string[]; node_id: string }[];
          crm_actions: Record<string, unknown>[];
          waiting_for_reply: boolean;
          completed: boolean;
          session_state: Record<string, unknown>;
        }>(v(`/whatsapp/flows/${id}/simulate`), { message, session_state }),
      billing: () => http.get<WhatsAppBillingSummary>(v("/whatsapp/billing")),
      addCredits: (body: { amount: string; reference?: string; description?: string }) =>
        http.post<{ account: WhatsAppAccount; transaction: WhatsAppTransaction }>(v("/whatsapp/billing/credits"), body),
      transactions: () => http.get<WhatsAppTransaction[]>(v("/whatsapp/transactions")),
      apiDocs: () =>
        http.get<{
          webhook_url: string;
          verify_token: string;
          phone_number_id: string | null;
          waba_id: string | null;
          send_endpoint: string;
          broadcast_endpoint: string;
        }>(v("/whatsapp/api-docs")),
    },

    integrations: {
      list: () => http.get<IntegrationItem[]>(v("/integrations")),
      update: (provider: string, body: Body) => http.put<IntegrationItem>(v(`/integrations/${provider}`), body),
      test: (provider: string) => http.post<{ ok: boolean; lead_id: string | null; message: string }>(v(`/integrations/${provider}/test`), {}),
      logs: (provider: string) => http.get<IntegrationLogItem[]>(v(`/integrations/${provider}/logs`)),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

export type {
  ControlCenter,
  Dashboard,
  Feature,
  FeatureCollection,
  LeadImportError,
  LeadImportJob,
  LeadImportResult,
  ParcelFeatureProps,
  Pipeline,
  PlatformTenantAdmin,
  PriorityQueue,
  PriorityQueueItem,
  SalesBooking,
  SalesBroker,
  SalesCommission,
  SalesDemandNote,
  SalesLead,
  SalesLeadActivity,
  SalesMilestone,
  SalesProject,
  SalesReceipt,
  SalesReservation,
  SalesUnit,
  SyncOp,
  SyncPull,
  SyncResult,
  Tenant,
  WhatsAppAccount,
  WhatsAppBillingSummary,
  WhatsAppBroadcast,
  WhatsAppConversation,
  WhatsAppFlow,
  WhatsAppFlowEdge,
  WhatsAppFlowNode,
  WhatsAppMessage,
  WhatsAppOverview,
  WhatsAppTemplate,
  WhatsAppTransaction,
} from "@landcrm/domain";
