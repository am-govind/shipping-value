import type { Measurement } from "./measure";

export type UUID = string;
export type ISODate = string;
export type ISODateTime = string;
/** Decimal serialized as string. Never parse to number for arithmetic. */
export type Money = string;
export type DecimalString = string;

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

export interface Me {
  id: UUID;
  email: string | null;
  display_name: string | null;
  phone?: string | null;
  title?: string | null;
  is_system_admin: boolean;
  tenant_id: UUID | null;
  branch_id: UUID | null;
  active_branch_id: UUID | null;
  permissions: string[];
  role_keys: string[];
  memberships: { tenant_id: UUID; tenant_name: string; branch_id: UUID | null; role_keys: string[]; role_ids?: UUID[] }[];
  terminology: Record<"state" | "district" | "tehsil" | "village", string>;
  features?: Record<string, boolean>;
}

export interface UserSummary {
  id: UUID;
  email: string | null;
  display_name: string | null;
  phone?: string | null;
  is_active: boolean;
}

export interface Branch {
  id: UUID;
  tenant_id: UUID;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
}

export interface OrganizationChartInvitation {
  id: UUID;
  email: string;
  role_keys: string[];
  created_at: ISODateTime;
  expires_at: ISODateTime | null;
}

export interface OrganizationChartMember {
  membership_id: UUID;
  user_id: UUID;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  last_login_at: ISODateTime | null;
  title: string | null;
  role_keys: string[];
  role_ids?: UUID[];
  membership_is_active: boolean;
  user_is_active: boolean;
  reports_to_id?: UUID | null;
  reports_to_name?: string | null;
  direct_reports_count?: number;
}

export interface StaffMemberOut {
  membership_id: UUID;
  user: UserSummary;
  is_active: boolean;
  title: string | null;
  role_keys: string[];
  role_ids?: UUID[];
  branch_id: UUID | null;
  reports_to_id?: UUID | null;
  reports_to_name?: string | null;
  direct_reports_count?: number;
}

export interface IntegrationItem {
  provider: string;
  name: string;
  category: string;
  method: string;
  description: string;
  status: "connected" | "disconnected" | "error";
  is_active: boolean;
  webhook_url: string;
  webhook_secret: string;
  has_credentials: boolean;
  credential_fields: { key: string; label: string; type: string; placeholder: string }[];
  default_branch_id: UUID | null;
  default_project_id: UUID | null;
  default_assignee_id: UUID | null;
  last_synced_at: ISODateTime | null;
  leads_captured: number;
  last_error: string | null;
}

export interface IntegrationLogItem {
  id: UUID;
  provider: string;
  direction: string;
  status: string;
  lead_id: UUID | null;
  external_id: string | null;
  payload_preview: string | null;
  error: string | null;
  created_at: ISODateTime;
}

export interface CompanySummary {
  filters: {
    time_range: string;
    staff_id: string | null;
    source: string | null;
    primary_source: string | null;
    staff_options: { id: string; name: string }[];
    source_options: string[];
    primary_source_options: string[];
  };
  kpis: {
    total_leads: number;
    unassigned_leads: number;
    pipeline_stages: number;
    lead_sources: number;
    active_deals: number;
    closed_won_deals: number;
    properties: number;
    owners: number;
    calls_logged: number;
    calls_connected: number;
    site_visits: number;
    whatsapp_conversations: number;
    whatsapp_messages_sent: number;
    whatsapp_broadcasts: number;
  };
  stage_distribution: { stage: string; count: number; percentage: number }[];
  source_distribution: { source: string; count: number; percentage: number }[];
  source_quality: { source: string; total: number; qualified: number; booked: number; lost: number; conversion_rate: number }[];
  funnel: { stage: string; count: number; from_total_pct: number; step_pct: number }[];
  team_performance: {
    user_id: string;
    name: string;
    email: string | null;
    leads_assigned: number;
    calls_logged: number;
    calls_connected: number;
    site_visits: number;
    deals_owned: number;
    booked: number;
    conversion_rate: number;
  }[];
}

export interface OrganizationChartBranch {
  id: UUID;
  code: string;
  name: string;
  is_active: boolean;
  members: OrganizationChartMember[];
  invitations: OrganizationChartInvitation[];
}

export interface OrganizationChartTenant {
  id: UUID;
  name: string;
  slug: string;
  is_active: boolean;
  branches: OrganizationChartBranch[];
  leadership: OrganizationChartMember[];
  unassigned_members: OrganizationChartMember[];
  unassigned_invitations: OrganizationChartInvitation[];
}

export interface OrganizationChart {
  tenants: OrganizationChartTenant[];
}

export interface InventoryAssignment {
  id: UUID;
  unit_id: UUID;
  salesperson_user_id: UUID;
  branch_id: UUID;
  assigned_by_id: UUID;
  assigned_at: ISODateTime;
}

export interface GeoUnit {
  id: UUID;
  tenant_id: UUID | null;
  parent_id: UUID | null;
  level: "state" | "district" | "tehsil" | "village";
  name: string;
  local_name: string | null;
  code: string | null;
}

export interface OwnerContact {
  id: UUID;
  kind: "phone" | "email" | "whatsapp" | "address" | "other";
  value: string;
  label: string | null;
  is_primary: boolean;
}

export interface Owner {
  id: UUID;
  code: string;
  owner_type: string;
  full_name: string;
  local_name: string | null;
  relation_name: string | null;
  date_of_birth: ISODate | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  verified_by_id: UUID | null;
  verified_at: ISODateTime | null;
  verification_note: string | null;
  readiness: "unknown" | "not_interested" | "considering" | "ready_to_sell";
  notes: string | null;
  custom_fields: Record<string, unknown>;
  contacts: OwnerContact[];
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Property {
  id: UUID;
  tenant_id: UUID;
  branch_id: UUID | null;
  code: string;
  name: string;
  land_type: string;
  status: string;
  state_id: UUID | null;
  district_id: UUID | null;
  tehsil_id: UUID | null;
  village_id: UUID | null;
  survey_number: string | null;
  khasra_number: string | null;
  khata_number: string | null;
  address: string | null;
  pincode: string | null;
  latitude: DecimalString | null;
  longitude: DecimalString | null;
  active_geometry_id: UUID | null;
  area_value: DecimalString | null;
  area_unit: string | null;
  area_sqm_derived: DecimalString | null;
  land_use: string | null;
  road_access: string;
  road_frontage_value: DecimalString | null;
  road_frontage_unit: string | null;
  title_status: string;
  notes: string | null;
  custom_fields: Record<string, unknown>;
  deletion_status?: "none" | "pending_broker" | "pending_admin" | "approved" | "rejected";
  deletion_reason?: string | null;
  deletion_requested_by_id?: UUID | null;
  deletion_requested_at?: ISODateTime | null;
  deletion_broker_reviewed_by_id?: UUID | null;
  deletion_broker_reviewed_at?: ISODateTime | null;
  deletion_broker_notes?: string | null;
  deletion_reviewed_by_id?: UUID | null;
  deletion_reviewed_at?: ISODateTime | null;
  deletion_review_notes?: string | null;
  deleted_at?: ISODateTime | null;
  created_by_id: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface PropertyOwner {
  id: UUID;
  property_id: UUID;
  owner_id: UUID;
  owner: Owner;
  ownership_type: string;
  share_percent: DecimalString | null;
  record_reference: string | null;
  source_document_id: UUID | null;
  valid_from: ISODate | null;
  valid_to: ISODate | null;
  is_current: boolean;
  ended_reason: string | null;
  verification_status: string;
  verified_by_id: UUID | null;
  verified_at: ISODateTime | null;
  supersedes_id: UUID | null;
  created_at: ISODateTime;
}

export interface OwnershipSummary {
  total_share_percent: DecimalString;
  current_owner_count: number;
  verified_owner_count: number;
  is_complete: boolean;
  warnings: string[];
}

export interface MapPin {
  property_id: UUID;
  code: string;
  name: string;
  latitude: DecimalString;
  longitude: DecimalString;
  status: string;
  deal_id: UUID | null;
  deal_stage_key: string | null;
  deal_stage_name: string | null;
  asking_price?: Money | null;
  expected_price?: Money | null;
  negotiated_price?: Money | null;
  color: string;
  has_geometry: boolean;
}

export interface Deal {
  id: UUID;
  code: string;
  property_id: UUID;
  title: string;
  status: "open" | "on_hold" | "won" | "lost" | "cancelled";
  is_active: boolean;
  priority: string;
  source: string | null;
  template_version_id: UUID;
  activation_id: UUID | null;
  current_stage_id: UUID | null;
  stage_entered_at: ISODateTime | null;
  active_override_reason: string | null;
  currency: string;
  asking_price: Money | null;
  expected_price: Money | null;
  negotiated_price: Money | null;
  next_action: string | null;
  next_action_due: ISODate | null;
  next_action_assignee_id: UUID | null;
  started_at: ISODateTime;
  closed_at: ISODateTime | null;
  close_reason: string | null;
  notes: string | null;
  custom_fields: Record<string, unknown>;
  deletion_status?: "none" | "pending_broker" | "pending_admin" | "approved" | "rejected";
  deletion_reason?: string | null;
  deletion_requested_by_id?: UUID | null;
  deletion_requested_at?: ISODateTime | null;
  deletion_broker_reviewed_by_id?: UUID | null;
  deletion_broker_reviewed_at?: ISODateTime | null;
  deletion_broker_notes?: string | null;
  deletion_reviewed_by_id?: UUID | null;
  deletion_reviewed_at?: ISODateTime | null;
  deletion_review_notes?: string | null;
  deleted_at?: ISODateTime | null;
  created_by_id: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface DealListItem extends Deal {
  property_name: string;
  property_code: string;
  current_stage_key: string | null;
  current_stage_name: string | null;
}

export interface ChecklistItem {
  id: UUID;
  key: string;
  label: string;
  is_required: boolean;
  is_hidden: boolean;
  status: "pending" | "done" | "not_applicable" | "bypassed";
  note: string | null;
  document_id: UUID | null;
  document_class_key: string | null;
  completed_by_id: UUID | null;
  completed_at: ISODateTime | null;
}

export interface DealStage {
  id: UUID;
  stage_definition_id: UUID;
  key: string;
  name: string;
  category: string;
  color: string | null;
  position: number;
  status: "pending" | "active" | "completed" | "bypassed";
  is_terminal: boolean;
  is_skippable: boolean;
  sla_days: number | null;
  entered_at: ISODateTime | null;
  completed_at: ISODateTime | null;
  bypass_reason: string | null;
  checklist: ChecklistItem[];
}

export interface StageTransition {
  id: UUID;
  from_stage_id: UUID | null;
  to_stage_id: UUID;
  direction: "start" | "forward" | "backward" | "skip";
  reason: string | null;
  bypassed_stage_ids: UUID[];
  bypassed_checklist_item_ids: UUID[];
  actor_id: UUID | null;
  occurred_at: ISODateTime;
}

export interface OwnershipSnapshot {
  id: UUID;
  reason: "deal_start" | "ownership_confirmed";
  owners: Record<string, unknown>[];
  summary: OwnershipSummary;
  note: string | null;
  taken_by_id: UUID | null;
  taken_at: ISODateTime;
}

export interface DueDiligenceItem {
  id: UUID;
  deal_id: UUID;
  category: "legal" | "technical" | "revenue" | "survey";
  title: string;
  status: string;
  severity: string | null;
  findings: string | null;
  assignee_id: UUID | null;
  reviewer_id: UUID | null;
  reviewed_at: ISODateTime | null;
  document_ids: UUID[];
  due_date: ISODate | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface DDSummary {
  category: string;
  status: string;
  total: number;
  clear: number;
  issues: number;
  open: number;
}

export interface NegotiationEntry {
  id: UUID;
  party: string;
  kind: string;
  amount: Money | null;
  terms: string | null;
  occurred_at: ISODateTime;
  recorded_by_id: UUID | null;
}

export interface Agreement {
  id: UUID;
  deal_id: UUID;
  kind: string;
  status: string;
  reference_number: string | null;
  amount: Money | null;
  signed_on: ISODate | null;
  registered_on: ISODate | null;
  valid_until: ISODate | null;
  document_id: UUID | null;
  key_terms: Record<string, unknown>;
  notes: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Task {
  id: UUID;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: ISODate | null;
  assignee_id: UUID | null;
  property_id: UUID | null;
  deal_id: UUID | null;
  deal_stage_id: UUID | null;
  site_visit_id: UUID | null;
  completed_at: ISODateTime | null;
  created_by_id: UUID | null;
  client_ref: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface DocumentClass {
  id: UUID;
  tenant_id: UUID | null;
  key: string;
  name: string;
  category: string;
  is_sensitive: boolean;
  default_access_policy: string;
  requires_expiry: boolean;
  applies_to: string[];
  description: string | null;
}

export interface DocumentVersion {
  id: UUID;
  version_no: number;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  note: string | null;
  uploaded_by_id: UUID | null;
  uploaded_at: ISODateTime;
}

export interface CrmDocument {
  id: UUID;
  class_id: UUID;
  class_key: string;
  class_name: string;
  category: string;
  is_sensitive: boolean;
  is_redacted: boolean;
  title: string | null;
  description: string | null;
  property_id: UUID | null;
  deal_id: UUID | null;
  owner_id: UUID | null;
  site_visit_id: UUID | null;
  access_policy: "standard" | "restricted" | "confidential";
  review_status: "pending_review" | "approved" | "rejected" | "needs_changes";
  reviewer_id: UUID | null;
  reviewed_at: ISODateTime | null;
  review_note: string | null;
  current_version_no: number;
  expiry_date: ISODate | null;
  renewal_due_date: ISODate | null;
  reference_number: string | null;
  issued_on: ISODate | null;
  created_by_id: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  versions: DocumentVersion[];
}

export interface DocumentCompleteness {
  received: number;
  required: number;
  label: string;
  percent: number;
  missing: CompletenessItem[];
  items: CompletenessItem[];
}

export interface CompletenessItem {
  class_key: string;
  class_name: string;
  category: string;
  status: "missing" | "received" | "approved" | "rejected" | "bypassed";
  document_ids: UUID[];
  has_expired: boolean;
}

export interface MapUpload {
  id: UUID;
  property_id: UUID;
  file_kind: "geojson" | "kml" | "pdf" | "image";
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  description: string | null;
  uploaded_by_id: UUID | null;
  uploaded_at: ISODateTime;
  processing_status: string | null;
  processing_message: string | null;
}

export interface GeometryVersion {
  id: UUID;
  property_id: UUID;
  version_no: number;
  geojson: GeoJSONPolygon;
  source: string;
  source_upload_id: UUID | null;
  source_page: number | null;
  georeference: Record<string, unknown>;
  status: "draft" | "submitted" | "approved" | "rejected" | "superseded";
  area_sqm: DecimalString | null;
  perimeter_m: DecimalString | null;
  calc_method: string | null;
  validation: { valid: boolean; errors: string[]; warnings: string[] };
  confidence: string | null;
  notes: string | null;
  created_by_id: UUID | null;
  submitted_at: ISODateTime | null;
  reviewed_by_id: UUID | null;
  reviewed_at: ISODateTime | null;
  review_note: string | null;
  created_at: ISODateTime;
  is_active: boolean;
  notice: string;
}

export interface GeoJSONPolygon {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
}

export interface NearbyFeature {
  id: UUID;
  kind: string;
  name: string | null;
  ref: string | null;
  distance_m: number;
  latitude: number | null;
  longitude: number | null;
  source: string;
  confidence: string;
  fetched_at: ISODateTime;
  derived: true;
}

export interface PaymentMilestone {
  id: UUID;
  deal_id: UUID;
  kind: string;
  label: string;
  position: number;
  planned_amount: Money;
  currency: string;
  due_date: ISODate | null;
  status: string;
  approval_status: string;
  approved_by_id: UUID | null;
  approved_at: ISODateTime | null;
  approval_note: string | null;
  payee_owner_id: UUID | null;
  notes: string | null;
  created_by_id: UUID | null;
  created_at: ISODateTime;
}

export interface Payment {
  id: UUID;
  deal_id: UUID;
  milestone_id: UUID | null;
  amount: Money;
  currency: string;
  paid_on: ISODate;
  mode: string;
  reference: string | null;
  payee_owner_id: UUID | null;
  receipt_document_id: UUID | null;
  status: "recorded" | "approved" | "rejected" | "reversed";
  recorded_by_id: UUID;
  approved_by_id: UUID | null;
  approved_at: ISODateTime | null;
  decision_note: string | null;
  reversal_reason: string | null;
  reversed_at: ISODateTime | null;
  notes: string | null;
  created_at: ISODateTime;
}

export interface FinancialSummary {
  currency: string;
  asking_price: Money | null;
  expected_price: Money | null;
  negotiated_price: Money | null;
  balance_basis: string | null;
  planned_total: Money;
  unplanned_amount: Money | null;
  advance_planned: Money;
  advance_paid: Money;
  paid_total: Money;
  pending_approval_total: Money;
  balance_amount: Money | null;
  overdue_milestones: number;
  next_due: { milestone_id: UUID; label: string; due_date: ISODate; planned_amount: Money } | null;
}

export interface SiteVisitAttendee {
  id: UUID;
  user_id: UUID | null;
  owner_id: UUID | null;
  name: string | null;
  contact: string | null;
  role: string;
  is_assigned: boolean;
  attended: boolean | null;
}

export interface SiteVisit {
  id: UUID;
  property_id: UUID | null;
  deal_id: UUID | null;
  title: string;
  purpose: string | null;
  scheduled_start: ISODateTime;
  scheduled_end: ISODateTime | null;
  status: "scheduled" | "in_progress" | "completed" | "cancelled" | "missed";
  outcome: string | null;
  meeting_point: string | null;
  check_in_at: ISODateTime | null;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_accuracy_m: number | null;
  check_out_at: ISODateTime | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  client_ref: string | null;
  created_by_id: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  attendees: SiteVisitAttendee[];
}

export interface SiteVisitNote {
  id: UUID;
  body: string;
  author_id: UUID | null;
  latitude: number | null;
  longitude: number | null;
  client_ref: string | null;
  recorded_at: ISODateTime;
  created_at: ISODateTime;
}

export interface SiteVisitMedia {
  id: UUID;
  kind: "photo" | "video" | "audio";
  filename: string;
  content_type: string;
  size_bytes: number;
  caption: string | null;
  latitude: number | null;
  longitude: number | null;
  captured_at: ISODateTime | null;
  uploaded_by_id: UUID | null;
  uploaded_at: ISODateTime;
  client_ref: string | null;
}

export interface SiteVisitDetail extends SiteVisit {
  notes: SiteVisitNote[];
  media: SiteVisitMedia[];
  conflicts: { visit_id: UUID; title: string; scheduled_start: ISODateTime }[];
}

export interface Edge {
  name: string;
  length: Measurement;
  direction?: string | null;
  notes?: string | null;
}

export interface SiteSource {
  document_id?: UUID | null;
  map_upload_id?: UUID | null;
  page_number?: number | null;
  map_label?: string | null;
  region_reference?: string | null;
  layout_reference?: string | null;
}

export interface SiteLocation {
  property_id?: UUID | null;
  project_name?: string | null;
  state_id?: UUID | null;
  district_id?: UUID | null;
  tehsil_id?: UUID | null;
  village_id?: UUID | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  description?: string | null;
}

interface SiteCommon {
  status: string;
  source: SiteSource;
  location: SiteLocation;
  notes?: string | null;
}

export interface LandPlotData extends SiteCommon {
  property_type: "land_plot";
  plot_label?: string | null;
  area?: Measurement | null;
  length?: Measurement | null;
  width?: Measurement | null;
  frontage?: Measurement | null;
  cut_dimensions: Edge[];
  edges: Edge[];
  road_access?: { road_type?: string | null; road_width?: Measurement | null; access_notes?: string | null } | null;
}

export interface ResidentialUnitData extends SiteCommon {
  property_type: "apartment" | "studio_flat";
  unit_number?: string | null;
  floor?: string | null;
  total_area?: Measurement | null;
  carpet_area?: Measurement | null;
  built_up_area?: Measurement | null;
  super_built_up_area?: Measurement | null;
  rooms?: number | null;
  bathrooms?: number | null;
}

export interface CommercialUnitData extends SiteCommon {
  property_type: "commercial_unit";
  unit_number?: string | null;
  floor?: string | null;
  total_area?: Measurement | null;
  carpet_area?: Measurement | null;
  built_up_area?: Measurement | null;
  frontage?: Measurement | null;
  access?: string | null;
  usage_type?: string | null;
}

export type SiteData = LandPlotData | ResidentialUnitData | CommercialUnitData;

export interface SiteRevision {
  id: UUID;
  site_record_id: UUID;
  revision_no: number;
  change_type: "create" | "update";
  data: SiteData;
  derived: Record<string, unknown>;
  match_decision: { decision: "new" | "update"; considered_candidates: UUID[] };
  change_note: string | null;
  status: "pending" | "approved" | "rejected" | "superseded";
  submitted_by_id: UUID;
  submitted_at: ISODateTime;
  reviewed_by_id: UUID | null;
  reviewed_at: ISODateTime | null;
  review_note: string | null;
}

export interface SiteRecord {
  id: UUID;
  branch_id: UUID | null;
  site_code: string;
  property_type: string;
  approval_state: "pending" | "approved" | "rejected";
  active_revision_id: UUID | null;
  pending_revision_id: UUID | null;
  status: string | null;
  property_id: UUID | null;
  source_document_id: UUID | null;
  source_map_upload_id: UUID | null;
  plot_label: string | null;
  unit_number: string | null;
  project_name: string | null;
  location_text: string | null;
  latitude: number | null;
  longitude: number | null;
  area_value: DecimalString | null;
  area_unit: string | null;
  area_sqm_derived: DecimalString | null;
  rooms: number | null;
  bathrooms: number | null;
  floor: string | null;
  usage_type: string | null;
  assigned_to_id?: UUID | null;
  assigned_at?: ISODateTime | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface SiteDetail extends SiteRecord {
  active_revision: SiteRevision | null;
  pending_revision: SiteRevision | null;
  history: SiteRevision[];
}

export interface MatchCandidate {
  site_id: UUID;
  site_code: string;
  score: number;
  reasons: string[];
  approval_state: string;
}

export interface ScoreFactor {
  key: string;
  label: string;
  weight: number;
  score: number | null;
  fact: string | null;
  explanation: string;
  missing: boolean;
}

export interface DealScore {
  id: UUID | null;
  deal_id: UUID;
  model_id: UUID;
  total: number;
  coverage: number;
  breakdown: ScoreFactor[];
  computed_at: ISODateTime | null;
}

export interface Notification {
  id: UUID;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface WorkflowStageDef {
  id: UUID;
  key: string;
  name: string;
  description: string | null;
  position: number;
  category: string;
  color: string | null;
  is_terminal: boolean;
  is_skippable: boolean;
  sla_days: number | null;
  checklist: { id: UUID; key: string; label: string; is_required: boolean; document_class_key: string | null }[];
}

export interface WorkflowVersion {
  id: UUID;
  template_id: UUID;
  version: number;
  status: "draft" | "published" | "retired";
  notes: string | null;
  published_at: ISODateTime | null;
  stages: WorkflowStageDef[];
}

export interface WorkflowTemplate {
  id: UUID;
  tenant_id: UUID | null;
  key: string;
  name: string;
  description: string | null;
  land_types: string[];
  is_archived: boolean;
  versions: { id: UUID; version: number; status: string; published_at: ISODateTime | null }[];
}

export interface WorkflowActivation {
  id: UUID;
  template_version_id: UUID;
  is_active: boolean;
  is_default: boolean;
  land_types: string[];
  config: { stage_labels?: Record<string, string>; sla_days?: Record<string, number>; hidden_optional_items?: string[] };
  created_at: ISODateTime;
  template_version: WorkflowVersion;
}

export interface AuditEvent {
  id: UUID;
  actor_id: UUID | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  changes: Record<string, unknown>;
  metadata_: Record<string, unknown>;
  request_id: string | null;
  occurred_at: ISODateTime;
}


export interface ChatDirectoryUser {
  id: UUID;
  display_name: string | null;
  email: string | null;
  title: string | null;
  branch_id: UUID | null;
  branch_name: string | null;
  role_names: string[];
  is_online: boolean;
}

export interface ChatRoomMember {
  user_id: UUID;
  display_name: string | null;
  email: string | null;
  title: string | null;
  last_read_at: ISODateTime | null;
  is_online: boolean;
}

export interface ChatAttachment {
  id: UUID;
  filename: string;
  content_type: string;
  size_bytes: number;
  created_at: ISODateTime;
}

export interface ChatMessage {
  id: UUID;
  room_id: UUID;
  sender_id: UUID;
  sender_name: string | null;
  sender_email: string | null;
  message_kind?: "text" | "activity";
  body: string;
  attachments?: ChatAttachment[];
  created_at: ISODateTime;
}

export interface ChatRoom {
  id: UUID;
  kind: "direct" | "group" | "branch" | "deal";
  name: string | null;
  branch_id: UUID | null;
  deal_id: UUID | null;
  last_message_text: string | null;
  last_message_at: ISODateTime | null;
  last_sender_name: string | null;
  unread_count: number;
  members: ChatRoomMember[];
}

export type ChatWsEvent =
  | { type: "message.new"; room_id: UUID; message: ChatMessage }
  | { type: "typing"; room_id: UUID; user_id: UUID; user_name: string | null; is_typing: boolean }
  | { type: "read.ack"; room_id: UUID; user_id: UUID; read_at: ISODateTime }
  | { type: "presence"; user_id: UUID; is_online: boolean }
  | { type: "room.created"; room_id: UUID };

export interface SalesProject {
  id: string; tenant_id: string; branch_id: string | null; code: string; name: string; source_deal_id: string | null; property_id: string | null;
  rera_number: string | null; project_type: string; status: string; address: string | null;
}
export interface SalesUnit {
  id: string; project_id: string; branch_id: string | null; unit_number: string; unit_type: string; area_sqft: string; base_price: string;
  plc_charges: string; status: string; lock_version: number;
}
export interface SalesBroker {
  id: string; branch_id: string | null; user_id: string | null; name: string; email: string | null; phone: string | null; rera_number: string | null;
  commission_percent: string; referral_code: string; is_active: boolean;
}
export interface SalesCommission {
  id: string; broker_id: string; broker_name: string | null; booking_id: string; unit_id: string; unit_number: string | null; project_name: string | null;
  lead_id: string; lead_name: string | null; base_amount: string; commission_percent: string; commission_amount: string;
  status: string; payout_reference: string | null; approved_at: string | null; paid_at: string | null; created_at: string;
}
export interface SalesLead {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  alt_phone?: string | null;
  source: string;
  primary_source?: string;
  status: string;
  priority?: string;
  broker_id: string | null;
  assigned_to_id: string | null;
  secondary_staff_id?: string | null;
  project_id: string | null;
  city?: string | null;
  budget?: string | null;
  listing_type?: string | null;
  construction_status?: string | null;
  property_type?: string | null;
  bhk_config?: string | null;
  tags?: string[];
  pinned_fields?: string[];
  is_starred?: boolean;
  is_walk_in?: boolean;
  latest_remark?: string | null;
  attribution_expires_at: string | null;
  notes: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface SalesCallLog {
  id: string;
  lead_id: string | null;
  staff_id: string | null;
  staff_name: string | null;
  lead_name: string | null;
  phone: string;
  direction: "outgoing" | "incoming";
  status: "dialed" | "answered" | "not_answered" | "missed";
  duration_sec: number;
  occurred_at: string;
  before_stage: string | null;
  after_stage: string | null;
  notes: string | null;
}

export interface SalesCallsReport {
  summary: {
    total_calls: number;
    unique_numbers: number;
    conversation_calls: number;
    total_duration_sec: number;
    avg_duration_sec: number;
    first_call_at: string | null;
    last_call_at: string | null;
  };
  logs: SalesCallLog[];
}

export interface SalesStaffMember {
  id: string;
  display_name: string | null;
  email: string;
}
export interface SalesLeadActivity {
  id: string; lead_id: string; activity_type: string; occurred_at: string; outcome: string | null;
  summary: string; next_follow_up_at: string | null; status_after: string | null;
  created_by_id: string | null; created_by_name: string | null; created_at: string;
}
export interface LeadImportError {
  row: number; kind: string; reason: string;
}
export interface LeadImportResult {
  filename: string; total_rows: number; created: number; skipped: number; failed: number;
  errors: LeadImportError[]; errors_truncated: boolean;
}
export interface LeadImportJob {
  id: string; status: string; filename: string | null; created_at: string;
  started_at: string | null; finished_at: string | null; last_error: string | null;
  result: LeadImportResult | null;
}
export interface SalesReservation {
  id: string; unit_id: string; lead_id: string; broker_id: string | null; token_amount: string;
  receipt_reference: string; status: string; expires_at: string;
}
export interface SalesBooking {
  id: string; reservation_id: string; unit_id: string; lead_id: string; status: string; booked_at: string; agreement_reference: string | null;
}
export interface SalesMilestone {
  id: string; project_id: string; unit_id: string | null; lead_id: string | null; key: string; name: string; percentage: string; position: number; trigger: string;
  due_date: string | null; completed_at: string | null; has_demand_notes: boolean;
}
export interface SalesDemandNote {
  id: string; booking_id: string; milestone_key: string; description: string; principal_amount: string;
  tax_amount: string; due_at: string; status: string; project_id: string; unit_number: string; buyer_name: string;
}
export interface SalesReceipt {
  id: string; demand_note_id: string; amount: string; paid_at: string; mode: string; reference: string;
  status: string; reviewed_by_id: string | null; reviewed_at: string | null; review_note: string | null;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  default_currency: string;
  is_active: boolean;
  settings: Record<string, unknown>;
}

export interface PlatformTenantAdmin {
  tenant_id: string;
  tenant_name: string;
  membership_id: string | null;
  invitation_id: string | null;
  email: string;
  display_name: string | null;
  is_active: boolean | null;
  can_reactivate: boolean;
  accepted_at: string | null;
  created_at: string | null;
}

export interface Feature<P = object> {
  type: "Feature";
  geometry: GeoJSONPolygon;
  properties: P;
}

export interface FeatureCollection<P = object> {
  type: "FeatureCollection";
  features: Feature<P>[];
}

export interface ParcelFeatureProps {
  property_id: string;
  code: string;
  name: string;
  status: string;
  color: string;
  area_sqm: string | null;
  derived: true;
}

export interface SyncOp {
  op: "site_visit.create" | "site_visit.check_in" | "site_visit.check_out" | "site_visit.note" | "task.create" | "task.update";
  client_ref: string;
  visit_id?: string;
  visit_client_ref?: string;
  task_id?: string;
  payload: Record<string, unknown>;
}

export interface SyncResult {
  client_ref: string;
  status: "applied" | "error";
  id: string | null;
  error: string | null;
}

export interface SyncPull {
  server_time: string;
  site_visits: SiteVisit[];
  tasks: Task[];
  properties: { id: string; code: string; name: string; status: string; latitude: string | null; longitude: string | null; survey_number: string | null; address: string | null; updated_at: string }[];
}

export interface ControlCenter {
  deal: { id: string; code: string; title: string; status: string; priority: string; is_active: boolean; started_at: string; active_override_reason: string | null };
  property: {
    id: string; code: string; name: string; land_type: string; status: string; survey_number: string | null; khasra_number: string | null;
    location: Record<string, string | undefined>; area: { value: string | null; unit: string | null; sqm_derived: string | null };
    latitude: string | null; longitude: string | null; road_access: string; title_status: string; land_use: string | null;
    geometry: { id: string; version: number; area_sqm: string | null; perimeter_m: string | null; derived: true; reviewed_at: string | null } | null;
  };
  stage: {
    current: { key: string; name: string; category: string; color: string | null } | null;
    days_in_stage: number | null; sla_days: number | null; is_overdue: boolean;
    progress: { total_stages: number; completed_stages: number; bypassed_stages: number; percent: number; current_position: number | null };
    stages: { key: string; name: string; status: string; color: string | null }[];
  };
  owners: {
    summary: OwnershipSummary;
    items: { owner_id: string; name: string; share_percent: string | null; ownership_type: string; ownership_verification: string; identity_verification: string; readiness: string }[];
  };
  documents: DocumentCompleteness | null;
  due_diligence: Record<string, DDSummary>;
  financials: FinancialSummary | null;
  next_action: { action: string | null; due_date: string | null; assignee: { id: string; name: string | null } | null; is_overdue: boolean };
  open_tasks: { id: string; title: string; priority: string; status: string; due_date: string | null; assignee_id: string | null }[];
  upcoming_visits: { id: string; title: string; scheduled_start: string; status: string }[];
  score: { total: number; coverage: number; computed_at: string; breakdown: DealScore["breakdown"] } | null;
}

export interface Pipeline {
  activation_id: string | null;
  template_version_id?: string;
  stages: {
    key: string; name: string; color: string | null; category: string; sla_days: number | null; count: number; value: string;
    deals: { deal_id: string; code: string; title: string; priority: string; property_id: string; property_name: string; amount: string | null; currency: string; days_in_stage: number | null; is_stuck: boolean; next_action: string | null; next_action_due: string | null }[];
  }[];
  totals: { deals?: number; value?: string };
}

export interface Dashboard {
  branch_breakdown: { branch_id: string | null; branch_name: string; active_deals: number; pipeline_value: string | null; properties: number }[] | null;
  deals: { by_status: Record<string, number>; active: number; pipeline_value: string; won_this_month: number; by_stage: { stage: string; color: string | null; count: number }[] };
  properties: { total: number };
  payments: { due_next_30_days: number; due_next_30_days_amount: string; overdue_milestones: number };
  tasks: { overdue: number; mine_open: number };
  documents: { pending_review: number; expiring_30_days: number; expired: number };
  geometry: { awaiting_review: number };
  inventory: { approved: number; pending_approval: number };
  site_visits: { upcoming_7_days: number };
}

export interface PriorityQueueItem {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  urgency: "critical" | "high" | "normal";
  badge: string;
  assignee?: string | null;
  link: string;
  due_at: string | null;
  score: number;
}

export interface PriorityQueue {
  items: PriorityQueueItem[];
  counts: { total: number; critical: number; high: number };
}

export interface BranchCreate {
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface BranchUpdate {
  name?: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  is_active?: boolean;
}

export interface OwnerContactCreate {
  kind?: string;
  value?: string;
  label?: string | null;
  is_primary?: boolean;
}

export interface OwnerCreate {
  full_name?: string;
  local_name?: string | null;
  owner_type?: string;
  notes?: string | null;
  contacts?: OwnerContactCreate[];
  [key: string]: unknown;
}

export type OwnerUpdate = Partial<OwnerCreate>;

export interface PropertyCreate {
  name?: string;
  land_type?: string;
  status?: string;
  survey_number?: string | null;
  khasra_number?: string | null;
  khata_number?: string | null;
  address?: string | null;
  area_value?: Money | null;
  area_unit?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  state_id?: UUID | null;
  district_id?: UUID | null;
  tehsil_id?: UUID | null;
  village_id?: UUID | null;
  [key: string]: unknown;
}

export type PropertyUpdate = Partial<PropertyCreate>;

export interface PropertyOwnerCreate {
  owner_id: UUID;
  ownership_type?: string;
  share_percent?: string | null;
  valid_from?: string | null;
  supersedes_id?: UUID | null;
  record_reference?: string;
  notes?: string | null;
}

export interface DealCreate {
  property_id: UUID;
  title?: string;
  priority?: string;
  asking_price?: Money | null;
  expected_price?: Money | null;
  negotiated_price?: Money | null;
  currency?: string;
  activation_id?: UUID | null;
  override_active_deal?: boolean;
  override_reason?: string | null;
  [key: string]: unknown;
}

export type DealUpdate = Partial<DealCreate> & {
  next_action?: string | null;
  next_action_due?: string | null;
  next_action_assignee_id?: UUID | null;
};

export interface ChecklistUpdate {
  status?: string;
  note?: string | null;
  document_id?: UUID | null;
}

export interface DueDiligenceCreate {
  category: string;
  title: string;
  description?: string | null;
  priority?: string;
  due_date?: string | null;
  assignee_id?: UUID | null;
  [key: string]: unknown;
}

export interface DueDiligenceUpdate {
  status?: string;
  note?: string | null;
  document_ids?: UUID[];
  assignee_id?: UUID | null;
  due_date?: string | null;
}

export interface NegotiationCreate {
  kind: string;
  party?: string;
  amount?: Money | null;
  terms?: string;
  note?: string | null;
  occurred_at?: string | null;
}

export interface AgreementCreate {
  kind: string;
  title?: string;
  status?: string;
  reference_number?: string | null;
  amount?: Money | null;
  signed_on?: string | null;
  registered_on?: string | null;
  valid_until?: string | null;
  document_id?: UUID | null;
  notes?: string | null;
  [key: string]: unknown;
}

export type AgreementUpdate = Partial<AgreementCreate> & { status?: string };

export interface PaymentMilestoneCreate {
  kind: string;
  label: string;
  planned_amount: Money;
  due_date?: string | null;
  position?: number;
  payee_owner_id?: UUID | null;
  notes?: string | null;
}

export interface PaymentMilestoneUpdate {
  label?: string;
  planned_amount?: Money;
  due_date?: string | null;
  position?: number;
  notes?: string | null;
  reason: string;
}

export interface PaymentCreate {
  milestone_id?: UUID | null;
  amount: Money;
  paid_on: string;
  mode: string;
  reference?: string | null;
  payee_owner_id?: UUID | null;
  receipt_document_id?: UUID | null;
  notes?: string | null;
}

export interface TaskCreate {
  title?: string;
  description?: string | null;
  priority?: string;
  due_date?: string | null;
  assignee_id?: UUID | null;
  property_id?: UUID | null;
  deal_id?: UUID | null;
  deal_stage_id?: UUID | null;
  site_visit_id?: UUID | null;
  client_ref?: string | null;
}

export interface TaskUpdate {
  title?: string;
  description?: string | null;
  status?: string;
  priority?: string;
  due_date?: string | null;
  assignee_id?: UUID | null;
}

export interface SiteVisitCreate {
  title: string;
  property_id?: UUID | null;
  deal_id?: UUID | null;
  scheduled_start: string;
  scheduled_end?: string | null;
  notes?: string | null;
  client_ref?: string | null;
  [key: string]: unknown;
}

export type SiteVisitUpdate = Partial<SiteVisitCreate>;

export interface SalesProjectCreate {
  code: string;
  name: string;
  project_type?: string;
  rera_number?: string | null;
  address?: string | null;
  [key: string]: unknown;
}

export interface SalesProjectFromDeal {
  code: string;
  name: string;
  project_type?: string;
  rera_number?: string | null;
  address?: string | null;
}

export interface SalesUnitCreate {
  unit_number: string;
  unit_type: string;
  area_sqft: string;
  base_price: Money;
  plc_charges?: Money;
}

export interface SalesBrokerCreate {
  name: string;
  email?: string | null;
  phone?: string | null;
  rera_number?: string | null;
  commission_percent?: string;
  referral_code?: string;
}

export interface SalesLeadCreate {
  name: string;
  email?: string | null;
  phone?: string | null;
  alt_phone?: string | null;
  source?: string;
  primary_source?: string;
  status?: string;
  priority?: string;
  broker_id?: UUID | null;
  project_id?: UUID | null;
  assigned_to_id?: UUID | null;
  secondary_staff_id?: UUID | null;
  city?: string | null;
  budget?: string | null;
  listing_type?: string | null;
  construction_status?: string | null;
  property_type?: string | null;
  bhk_config?: string | null;
  tags?: string[];
  is_walk_in?: boolean;
  notes?: string | null;
}

export type SalesLeadUpdate = Partial<SalesLeadCreate> & {
  pinned_fields?: string[];
  is_starred?: boolean;
};

export interface SalesCallCreate {
  lead_id?: string | null;
  lead_name?: string | null;
  phone: string;
  direction?: "outgoing" | "incoming";
  status?: "dialed" | "answered" | "not_answered" | "missed";
  duration_sec?: number;
  occurred_at?: string;
  before_stage?: string | null;
  after_stage?: string | null;
  notes?: string | null;
}

export interface SalesLeadActivityCreate {
  activity_type: string;
  summary: string;
  occurred_at?: string;
  outcome?: string | null;
  next_follow_up_at?: string | null;
  status?: string | null;
  status_after?: string | null;
}

export interface SalesReservationCreate {
  lead_id: UUID;
  token_amount: Money;
  receipt_reference: string;
  broker_id?: UUID | null;
}

export interface SalesMilestoneCreate {
  key?: string;
  name: string;
  percentage: string;
  position: number;
  trigger: string;
  due_date?: string | null;
  unit_id?: UUID | null;
  lead_id?: UUID | null;
}

export type SalesMilestoneUpdate = Partial<SalesMilestoneCreate>;

export interface SalesReceiptCreate {
  amount: Money;
  paid_at?: string;
  mode: string;
  reference: string;
}

export interface WhatsAppAccount {
  id: UUID;
  business_name: string;
  waba_id: string | null;
  phone_number_id: string | null;
  display_phone_number: string | null;
  webhook_verify_token: string;
  has_access_token: boolean;
  has_app_secret: boolean;
  status: "disconnected" | "connected" | "error";
  connected_at: ISODateTime | null;
  auto_topup_enabled: boolean;
  credit_balance: DecimalString;
  used_credits: DecimalString;
  currency: string;
  category_rates: Record<string, string>;
  profile_about: string | null;
  profile_category: string | null;
}

export interface WhatsAppOverview {
  account: WhatsAppAccount;
  today: { sent: number; received: number; broadcasts: number; total: number };
  series: { date: string; sent: number; received: number }[];
  summary: { active_chats: number; templates: number; broadcasts: number; flows: number; credits: DecimalString; currency: string };
}

export interface WhatsAppTemplate {
  id: UUID;
  name: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  language: string;
  status: "APPROVED" | "PENDING" | "REJECTED";
  header_type: "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
  header_text: string | null;
  header_media_url: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: { type?: string; text: string; url?: string; phone_number?: string }[];
  variable_count: number;
  sample_values: string[];
  meta_template_id: string | null;
  last_synced_at: ISODateTime | null;
  updated_at: ISODateTime;
}

export interface WhatsAppFlowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface WhatsAppFlowEdge {
  id: string;
  source: string;
  target: string;
}

export interface WhatsAppFlow {
  id: UUID;
  name: string;
  description: string | null;
  category: "incoming" | "lead_added" | "reminder" | "stage_nurture";
  trigger_type: string;
  trigger_config: Record<string, unknown>;
  run_mode: "every_time" | "once";
  is_active: boolean;
  nodes: WhatsAppFlowNode[];
  edges: WhatsAppFlowEdge[];
  entered_count: number;
  sent_count: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface WhatsAppBroadcast {
  id: UUID;
  name: string;
  broadcast_type: "individual" | "stage_nurturing";
  template_id: UUID;
  template_name: string | null;
  status: "draft" | "scheduled" | "sending" | "sent" | "failed";
  scheduled_at: ISODateTime | null;
  sent_at: ISODateTime | null;
  total_recipients: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  estimated_cost: DecimalString;
  actual_cost: DecimalString;
  created_at: ISODateTime;
}

export interface WhatsAppConversation {
  id: UUID;
  contact_phone: string;
  contact_name: string | null;
  lead_id: UUID | null;
  last_message_at: ISODateTime | null;
  last_message_preview: string | null;
  unread_count: number;
  status: string;
  window_expires_at: ISODateTime | null;
}

export interface WhatsAppMessage {
  id: UUID;
  conversation_id: UUID;
  direction: "inbound" | "outbound";
  message_type: string;
  body: string;
  template_name: string | null;
  meta_message_id: string | null;
  status: string;
  category: string | null;
  cost: DecimalString;
  broadcast_id: UUID | null;
  flow_id: UUID | null;
  error_message: string | null;
  created_at: ISODateTime;
}

export interface WhatsAppBillingSummary {
  account: WhatsAppAccount;
  breakdown: Record<"MARKETING" | "UTILITY" | "AUTHENTICATION", { count: number; spend: DecimalString }>;
  usage: {
    id: UUID;
    created_at: ISODateTime;
    broadcast_name: string | null;
    template_name: string | null;
    recipient: string;
    recipient_name: string | null;
    message: string;
    category: string | null;
    cost: DecimalString;
    status: string;
  }[];
}

export interface WhatsAppTransaction {
  id: UUID;
  kind: string;
  amount: DecimalString;
  balance_after: DecimalString;
  category: string | null;
  description: string;
  reference: string | null;
  broadcast_id: UUID | null;
  message_id: UUID | null;
  created_at: ISODateTime;
}
