/**
 * FaqPage — Role-scoped Product FAQ & Guide page (/faq).
 *
 * Read-only guidance with a local word-matching & synonym search algorithm
 * and a categorized list of questions tailored to the signed-in user's role.
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Badge, Card, Input } from "../components/ui";
import { useMe } from "../lib/auth";

// ─── Types ───────────────────────────────────────────────────────────────────

type RoleScope =
  | "system_admin"
  | "tenant_admin"
  | "broker"
  | "salesperson"
  | "accounts"
  | "builder";

type FaqCategory =
  | "Platform & Tenants"
  | "Deals & Workflows"
  | "Properties & Maps"
  | "Sales & Billing"
  | "Team & Permissions"
  | "Navigation & Tips";

interface FaqItem {
  id: string;
  category: FaqCategory;
  /** If omitted, visible to all roles. Otherwise visible only if user has a matching role. */
  roles?: RoleScope[];
  question: string;
  keywords: string[];
  answer: string;
  where?: string;
  to?: string;
}

interface ScoredFaq {
  item: FaqItem;
  score: number;
}

const ROLE_LABELS: Record<RoleScope, string> = {
  system_admin: "System Administrator",
  tenant_admin: "Tenant Administrator",
  broker: "Broker / Branch Manager",
  salesperson: "Salesperson",
  accounts: "Accounts / Finance",
  builder: "Builder / Construction",
};

// ─── Role-Scoped FAQ Knowledge Base ───────────────────────────────────────────

const FAQ_ITEMS: FaqItem[] = [
  // ── System Admin (Platform) ──
  {
    id: "sys-tenants-scope",
    category: "Platform & Tenants",
    roles: ["system_admin"],
    question: "How do I manage tenants and switch into a company workspace?",
    keywords: ["system", "platform", "tenant", "tenants", "company", "switch", "create"],
    answer:
      "As a **System Administrator**, you manage company tenants globally under **Administration → Tenants**. To inspect a specific company's CRM data, select that tenant from the workspace selector in the top bar.",
    where: "Administration → Tenants / Top bar workspace selector",
    to: "/admin",
  },
  {
    id: "sys-no-assignment",
    category: "Platform & Tenants",
    roles: ["system_admin"],
    question: "Why can't a System Administrator be assigned to deals, properties, leads, or tasks?",
    keywords: ["system", "admin", "assign", "deal", "property", "lead", "task", "forbidden", "403"],
    answer:
      "System Administrators are **platform operators**, not company operational staff. To preserve tenant isolation and audit integrity, assigning deals, properties, leads, sites, or tasks to a System Administrator is blocked across both the UI and API.",
    where: "Platform-wide security boundary",
  },
  {
    id: "sys-global-workflows",
    category: "Platform & Tenants",
    roles: ["system_admin"],
    question: "How do global workflow templates and versions work?",
    keywords: ["workflow", "template", "version", "publish", "retire", "draft", "global"],
    answer:
      "You author and publish global **Workflow Templates** centrally. Published versions are immutable; updates require creating a new draft version. Retiring a version prevents new tenant activations without disrupting existing deals on older versions.",
    where: "Administration → Workflows",
    to: "/admin",
  },

  // ── Deals & Workflows ──
  {
    id: "deal-stages",
    category: "Deals & Workflows",
    roles: ["tenant_admin", "broker", "salesperson"],
    question: "How do deal workflow stages and checklists work?",
    keywords: ["deal", "stage", "workflow", "checklist", "move", "skip", "bypass", "sla", "pipeline"],
    answer:
      "Every acquisition deal follows your company's activated workflow template (from **New Lead** through **Due Diligence**, **Agreement to Sell**, and **Closed-Won/Lost**). Each stage has required and optional checklist items. Moving, skipping, or bypassing stages is audited with actor, reason, and timestamp.",
    where: "Deals → Open any deal → Workflow & Checklist",
    to: "/deals",
  },
  {
    id: "deal-active-override",
    category: "Deals & Workflows",
    roles: ["tenant_admin", "broker"],
    question: "Why can't we create a second active deal on the same property?",
    keywords: ["second", "active", "deal", "property", "duplicate", "block", "override", "multiple"],
    answer:
      "LandForge enforces **active-deal protection** so two acquisition deals don't conflict on the same parcel. A property can have multiple historical (closed) deals, but only one active deal at a time unless an authorized user with `deal.active_override` overrides it.",
    where: "Deals → New Deal / Property Details",
    to: "/deals",
  },
  {
    id: "deal-due-diligence",
    category: "Deals & Workflows",
    roles: ["tenant_admin", "broker", "salesperson"],
    question: "How do document uploads, reviews, and expiry alerts work?",
    keywords: ["document", "upload", "review", "approve", "due", "diligence", "expiry", "expire", "sensitive"],
    answer:
      "Documents are classified, versioned, and can carry an expiry date. Uploaded documents remain pending until a **Legal** or **Technical** reviewer approves or rejects them. Sensitive documents require `document.sensitive.read` permission, and expiring documents surface on the Dashboard 30 days ahead.",
    where: "Deals → Documents tab",
    to: "/deals",
  },
  {
    id: "deal-payment-receipts-sales",
    category: "Deals & Workflows",
    roles: ["broker"],
    question: "What happens after I record an acquisition payment receipt?",
    keywords: ["payment", "receipt", "milestone", "approve", "review", "recorded", "overdue"],
    answer:
      "Payment receipts are never auto-approved. Once recorded, they move through **Recorded → Reviewed → Approved** states by authorized finance/admin reviewers. Overdue milestones appear in your Dashboard Priority Action Queue.",
    where: "Deals → Open any deal → Finance tab",
    to: "/deals",
  },
  {
    id: "workflow-customize",
    category: "Deals & Workflows",
    roles: ["tenant_admin"],
    question: "How do I customize deal stage labels, SLA days, and optional checklist items?",
    keywords: ["customize", "workflow", "template", "activate", "sla", "label", "hide", "optional"],
    answer:
      "In **Administration → Workflows**, you can activate centrally published templates, map them to land types, rename **stage display labels**, set **SLA days**, and hide **optional** checklist items. Required checklist items cannot be hidden, and existing deals stay on the version they started with.",
    where: "Administration → Workflows",
    to: "/admin",
  },

  // ── Properties & Maps ──
  {
    id: "property-owners",
    category: "Properties & Maps",
    roles: ["tenant_admin", "broker", "salesperson"],
    question: "Can a property have multiple owners and ownership shares?",
    keywords: ["owner", "multiple", "share", "percentage", "parcel", "property", "snapshot"],
    answer:
      "Yes. A property can link multiple owners with their respective ownership percentages. Historical deal snapshots preserve who owned the parcel at the time of each deal.",
    where: "Properties → Property Details → Owners",
    to: "/properties",
  },
  {
    id: "property-delete-admin",
    category: "Properties & Maps",
    roles: ["tenant_admin"],
    question: "How do I approve or cancel a property deletion request?",
    keywords: ["delete", "remove", "removal", "cancel", "reason", "notification", "approval"],
    answer:
      "When a team member requests property removal, you can either **Approve** deletion or **Cancel** the request. Cancelling requires entering a **reason** (at least 3 characters) and automatically notifies the Branch Manager / Broker (and the Salesperson if they requested it).",
    where: "Properties → Deletion Requests",
    to: "/properties",
  },
  {
    id: "property-delete-field",
    category: "Properties & Maps",
    roles: ["broker", "salesperson"],
    question: "How do I request property removal and see why an admin cancelled it?",
    keywords: ["delete", "remove", "removal", "cancel", "reason", "notification", "popup"],
    answer:
      "Open the property and submit a **Removal Request**. A Tenant Admin will review it. If the admin cancels your request, you'll receive a notification — clicking that notification opens a popup showing who cancelled it and the exact reason.",
    where: "Properties → Request Removal / Notifications",
    to: "/notifications",
  },
  {
    id: "gis-geometry-draft",
    category: "Properties & Maps",
    roles: ["tenant_admin", "broker"],
    question: "How do GIS Map boundaries and geometry drafts get approved?",
    keywords: ["gis", "map", "geometry", "boundary", "polygon", "draft", "approve", "kml", "geojson"],
    answer:
      "Original uploaded map files remain immutable. New or edited parcel boundaries are saved as **geometry drafts** and must be approved by an authorized reviewer (`geometry.approve`) before becoming active on the GIS Map.",
    where: "GIS Map / Property Details → Geometry",
    to: "/map",
  },
  {
    id: "site-inventory-approval",
    category: "Properties & Maps",
    roles: ["tenant_admin", "broker", "builder"],
    question: "Why do Site Inventory edits show as pending?",
    keywords: ["inventory", "site", "pending", "approve", "plot", "change"],
    answer:
      "To protect inventory integrity, edits to Site Inventory remain **pending** until a Tenant Admin or authorized approver (`inventory.approve`) reviews and approves them.",
    where: "Site Inventory",
    to: "/inventory",
  },

  // ── Sales & Billing ──
  {
    id: "builder-project-convert",
    category: "Sales & Billing",
    roles: ["builder", "tenant_admin"],
    question: "How do I convert a Closed-Won land deal into a Project and Units?",
    keywords: ["project", "sales", "unit", "closed", "won", "convert", "builder", "plc"],
    answer:
      "Once an acquisition deal is **Closed-Won**, open **Project Sales** to create a **Project** linked to that deal, define **Units** (super built-up area, base agreement price, PLC), and manage construction-linked inventory.",
    where: "Project Sales",
    to: "/sales",
  },
  {
    id: "sales-leads-reservations",
    category: "Sales & Billing",
    roles: ["salesperson", "broker", "tenant_admin"],
    question: "How do Leads, Unit Reservations, and Bookings work?",
    keywords: ["lead", "leads", "reservation", "reserve", "book", "booking", "hold", "unit", "approve"],
    answer:
      "Track buyer inquiries in **Leads**, then place a **time-bound reservation hold** on an available unit. Reservations require approval before converting into a confirmed booking.",
    where: "Leads / Project Sales → Unit Details",
    to: "/leads",
  },
  {
    id: "accounts-clp-billing",
    category: "Sales & Billing",
    roles: ["accounts", "tenant_admin"],
    question: "How do CLP (Construction-Linked Billing), demand notes, and GST work?",
    keywords: ["clp", "billing", "demand", "note", "construction", "milestone", "gst", "collection", "accounts"],
    answer:
      "**CLP** ties buyer payment demands to construction milestones (e.g., Booking Amount, Foundation Completion, Possession). As **Accounts / Finance**, you issue **demand notes** (principal + GST), record buyer receipts, and track overdue collections.",
    where: "Project Sales → Unit Details / CLP Milestones",
    to: "/sales",
  },
  {
    id: "accounts-receipt-approval",
    category: "Sales & Billing",
    roles: ["accounts", "tenant_admin"],
    question: "How are payment receipts reviewed and approved?",
    keywords: ["payment", "receipt", "approve", "review", "recorded", "overdue", "milestone"],
    answer:
      "Payment receipts move through **Recorded → Reviewed → Approved** states and are never auto-approved. Overdue payment milestones surface in the Dashboard Priority Action Queue for immediate follow-up.",
    where: "Dashboard / Deals → Finance tab / Project Sales",
    to: "/sales",
  },

  // ── Team & Permissions ──
  {
    id: "admin-roles-overview",
    category: "Team & Permissions",
    roles: ["tenant_admin"],
    question: "What can each company role access when I invite team members?",
    keywords: ["role", "roles", "broker", "salesperson", "accounts", "finance", "builder", "invite", "scope"],
    answer:
      "• **Broker / Branch Manager**: Sees all deals, visits, tasks, and inventory in their assigned branch.\n• **Salesperson**: Sees and manages only their own assigned deals, visits, tasks, and units.\n• **Accounts / Finance**: Manages CLP demand notes, buyer collections, and milestone approvals.\n• **Builder / Construction**: Converts closed deals into projects and manages construction inventory.",
    where: "Administration → Team / Roles",
    to: "/admin",
  },
  {
    id: "admin-rights-locked",
    category: "Team & Permissions",
    roles: ["tenant_admin"],
    question: "Why can't I edit the Tenant Administrator role or my own role assignments?",
    keywords: ["tenant", "admin", "edit", "rights", "permissions", "locked", "self", "403"],
    answer:
      "By security design, the `tenant_admin` role and your own role assignments are **locked**. This prevents an administrator from accidentally stripping their own access or altering their own permissions.",
    where: "Administration → Roles / Team",
    to: "/admin",
  },
  {
    id: "branch-isolation-manager",
    category: "Team & Permissions",
    roles: ["tenant_admin", "broker"],
    question: "How does branch isolation work across my team?",
    keywords: ["branch", "isolation", "switch", "filter", "assign", "team", "broker", "salesperson"],
    answer:
      "Branch-scoped roles (Broker, Salesperson, Accounts) are assigned to a specific branch and only see data in that branch. As a Tenant Admin, you can switch branches or view **All branches** from the top header.",
    where: "Top bar branch selector / Administration → Branches",
    to: "/admin",
  },
  {
    id: "salesperson-visibility",
    category: "Team & Permissions",
    roles: ["salesperson"],
    question: "Why do I only see certain deals, units, visits, and tasks?",
    keywords: ["see", "visibility", "scope", "assigned", "own", "branch", "salesperson", "missing"],
    answer:
      "As a **Salesperson**, your workspace is scoped to your assigned branch and specifically to the **deals, units, site visits, and tasks assigned to you**. Ask your Broker / Branch Manager or Tenant Admin if you need a record assigned to you.",
    where: "Deals / Leads / Tasks / Site Visits",
    to: "/deals",
  },

  // ── Navigation & Tips (All roles) ──
  {
    id: "quick-jump",
    category: "Navigation & Tips",
    question: "How do I quickly search for pages, deals, or properties?",
    keywords: ["quick", "jump", "search", "find", "shortcut", "cmd", "ctrl", "k"],
    answer:
      "Click the **Quick jump...** bar centered in the top header or press **⌘K** (Mac) / **Ctrl+K** (Windows/Linux) from anywhere to jump straight to any page, deal, or property.",
    where: "Top header → Quick jump (⌘K)",
  },
  {
    id: "dark-mode",
    category: "Navigation & Tips",
    question: "How do I switch between Light, Dark, and System theme?",
    keywords: ["dark", "light", "theme", "mode", "appearance", "black", "settings"],
    answer:
      "Go to **Settings → Appearance** and choose **System**, **Light**, or **Dark** (pitch-black low-glare mode). Your preference is saved automatically.",
    where: "Settings → Appearance",
    to: "/settings",
  },
  {
    id: "site-visits-tasks",
    category: "Navigation & Tips",
    roles: ["tenant_admin", "broker", "salesperson"],
    question: "Where do I track overdue tasks and upcoming site visits?",
    keywords: ["task", "tasks", "site", "visit", "visits", "overdue", "priority", "queue"],
    answer:
      "Overdue tasks, SLA-breached deals, and overdue payments are aggregated in the **Dashboard Priority Action Queue**. You can also manage them directly in **Tasks** and **Site Visits** from the left sidebar.",
    where: "Dashboard / Tasks / Site Visits",
    to: "/tasks",
  },
];

const ALL_CATEGORIES: FaqCategory[] = [
  "Platform & Tenants",
  "Deals & Workflows",
  "Properties & Maps",
  "Sales & Billing",
  "Team & Permissions",
  "Navigation & Tips",
];

// ─── Role Helpers ─────────────────────────────────────────────────────────────

function getUserRoleScopes(me: ReturnType<typeof useMe>): RoleScope[] {
  const scopes = new Set<RoleScope>();
  if (me.is_system_admin) scopes.add("system_admin");
  for (const key of me.role_keys) {
    if (
      key === "tenant_admin" ||
      key === "broker" ||
      key === "salesperson" ||
      key === "accounts" ||
      key === "builder"
    ) {
      scopes.add(key);
    }
  }
  return Array.from(scopes);
}

// ─── Search & Word-Matching Algorithm ─────────────────────────────────────────

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "in", "on", "at", "to", "for", "of", "with", "by", "from", "about",
  "how", "what", "why", "where", "when", "who", "which", "can", "could",
  "do", "does", "did", "i", "me", "my", "we", "our", "you", "your", "it",
  "this", "that", "and", "or", "if", "not", "no", "yes", "please", "help",
]);

const SYNONYMS: Record<string, string[]> = {
  delete: ["delete", "remove", "removal", "cancel"],
  remove: ["remove", "delete", "removal", "cancel"],
  cancel: ["cancel", "reject", "reason", "notification"],
  role: ["role", "roles", "rights", "permission", "permissions", "access"],
  rights: ["rights", "permission", "permissions", "role", "locked"],
  permission: ["permission", "permissions", "rights", "role", "access"],
  pay: ["payment", "billing", "clp", "demand", "receipt", "milestone"],
  payment: ["payment", "billing", "clp", "demand", "receipt", "milestone"],
  bill: ["billing", "clp", "demand", "note", "gst", "payment"],
  billing: ["billing", "clp", "demand", "note", "gst", "payment"],
  map: ["map", "gis", "geometry", "boundary", "draft"],
  gis: ["gis", "map", "geometry", "boundary", "draft"],
  deal: ["deal", "stage", "workflow", "checklist", "sla", "pipeline"],
  stage: ["stage", "workflow", "checklist", "sla", "deal"],
  dark: ["dark", "light", "theme", "appearance", "mode"],
  theme: ["theme", "dark", "light", "appearance", "mode"],
  user: ["team", "member", "invite", "branch", "role"],
  team: ["team", "member", "invite", "branch", "role"],
  lead: ["lead", "unit", "reservation", "booking", "sales", "project"],
  book: ["book", "booking", "reservation", "unit", "project"],
  doc: ["document", "upload", "review", "expiry", "approve"],
  document: ["document", "upload", "review", "expiry", "approve"],
  visit: ["visit", "visits", "site", "task"],
  search: ["quick", "jump", "search", "find", "shortcut"],
  find: ["quick", "jump", "search", "find", "shortcut"],
};

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = raw.filter((w) => !STOP_WORDS.has(w));
  return meaningful.length > 0 ? meaningful : raw;
}

function searchFaqs(query: string, items: FaqItem[]): ScoredFaq[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return [];

  const scored: ScoredFaq[] = [];

  for (const item of items) {
    const qLower = item.question.toLowerCase();
    const aLower = item.answer.toLowerCase();
    const cLower = item.category.toLowerCase();
    const kwSet = item.keywords.map((k) => k.toLowerCase());

    let score = 0;
    let matchedTokens = 0;

    if (trimmed.length >= 3 && qLower.includes(trimmed)) score += 40;
    if (trimmed.length >= 3 && aLower.includes(trimmed)) score += 15;

    for (const tok of tokens) {
      let tokMatched = false;

      if (qLower.includes(tok)) {
        score += 12;
        tokMatched = true;
      }

      if (kwSet.some((k) => k === tok)) {
        score += 12;
        tokMatched = true;
      } else if (tok.length >= 3 && kwSet.some((k) => k.startsWith(tok) || tok.startsWith(k))) {
        score += 7;
        tokMatched = true;
      }

      if (cLower.includes(tok)) {
        score += 5;
        tokMatched = true;
      }

      if (aLower.includes(tok)) {
        score += 4;
        tokMatched = true;
      }

      const syns = SYNONYMS[tok];
      if (syns) {
        for (const syn of syns) {
          if (kwSet.includes(syn) || qLower.includes(syn)) {
            score += 5;
            tokMatched = true;
            break;
          }
        }
      }

      if (tokMatched) matchedTokens += 1;
    }

    if (score > 0) {
      score += Math.round((matchedTokens / tokens.length) * 15);
      scored.push({ item, score });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

// ─── Component ────────────────────────────────────────────────────────────────

export function FaqPage() {
  const me = useMe();
  const userScopes = useMemo(() => getUserRoleScopes(me), [me]);

  const roleScopedItems = useMemo(() => {
    return FAQ_ITEMS.filter((item) => {
      if (!item.roles || item.roles.length === 0) return true;
      return item.roles.some((r) => userScopes.includes(r));
    });
  }, [userScopes]);

  const availableCategories = useMemo(() => {
    return ALL_CATEGORIES.filter((cat) =>
      roleScopedItems.some((item) => item.category === cat)
    );
  }, [roleScopedItems]);

  const [query, setQuery] = useState("");
  const [selectedCat, setSelectedCat] = useState<FaqCategory | "All">("All");
  const [openIds, setOpenIds] = useState<Record<string, boolean>>(() => {
    const first = roleScopedItems[0];
    return first ? { [first.id]: true } : {};
  });

  const activeCat =
    selectedCat === "All" || availableCategories.includes(selectedCat)
      ? selectedCat
      : "All";

  const hasQuery = query.trim().length > 0;

  const displayedItems = useMemo(() => {
    const base =
      activeCat === "All"
        ? roleScopedItems
        : roleScopedItems.filter((f) => f.category === activeCat);
    if (!hasQuery) return base;
    return searchFaqs(query, base).map((s) => s.item);
  }, [query, activeCat, hasQuery, roleScopedItems]);

  const bestMatch = hasQuery && displayedItems.length > 0 ? displayedItems[0]! : null;

  function toggleItem(id: string) {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function expandAll() {
    const next: Record<string, boolean> = {};
    for (const item of displayedItems) next[item.id] = true;
    setOpenIds(next);
  }

  function collapseAll() {
    setOpenIds({});
  }

  const roleSummary =
    userScopes.length > 0
      ? userScopes.map((s) => ROLE_LABELS[s]).join(", ")
      : "Workspace Member";

  return (
    <section className="stack">
      <div className="page-header">
        <div>
          <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <h1>FAQ &amp; Product Guide</h1>
            <Badge tone="info">{roleSummary}</Badge>
          </div>
          <p className="muted">
            Questions tailored to your role. Search in your own words or browse below.
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={expandAll}>
            Expand all
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={collapseAll}>
            Collapse all
          </button>
        </div>
      </div>

      {/* Search & category filters */}
      <Card>
        <div className="stack" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 10 }}>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask or type keywords (e.g. delete property, workflow, permissions, quick jump)…"
              aria-label="Search FAQ questions"
              style={{ flex: 1 }}
            />
            {hasQuery && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setQuery("")}
              >
                Clear
              </button>
            )}
          </div>

          <div className="faq-filter-row">
            <button
              type="button"
              className={`faq-filter-pill${activeCat === "All" ? " active" : ""}`}
              onClick={() => setSelectedCat("All")}
            >
              All ({roleScopedItems.length})
            </button>
            {availableCategories.map((cat) => {
              const count = roleScopedItems.filter((f) => f.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  className={`faq-filter-pill${activeCat === cat ? " active" : ""}`}
                  onClick={() => setSelectedCat(cat)}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Highlighted best match when searching */}
      {bestMatch && (
        <Card
          title="Best match"
          actions={<Badge tone="info">{bestMatch.category}</Badge>}
        >
          <div className="stack" style={{ gap: 8 }}>
            <strong style={{ fontSize: 15 }}>{bestMatch.question}</strong>
            <div className="faq-answer-text">
              <RichText text={bestMatch.answer} />
            </div>
            {(bestMatch.where || bestMatch.to) && (
              <div className="row" style={{ gap: 10, marginTop: 4, flexWrap: "wrap" }}>
                {bestMatch.where && (
                  <span className="muted small">Where: {bestMatch.where}</span>
                )}
                {bestMatch.to && (
                  <Link to={bestMatch.to} className="small" style={{ fontWeight: 600 }}>
                    Open section →
                  </Link>
                )}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Full / filtered FAQ list */}
      <Card
        title={
          hasQuery
            ? `Matching questions (${displayedItems.length})`
            : `All questions for your role (${displayedItems.length})`
        }
      >
        {displayedItems.length === 0 ? (
          <div className="empty">
            No FAQ matched "{query}". Try simpler keywords or clear the search to browse all{" "}
            {roleScopedItems.length} questions for your role.
          </div>
        ) : (
          <div className="faq-page-list">
            {displayedItems.map((item) => {
              const isOpen = !!openIds[item.id];
              return (
                <div key={item.id} className={`faq-page-item${isOpen ? " open" : ""}`}>
                  <button
                    type="button"
                    className="faq-page-trigger"
                    onClick={() => toggleItem(item.id)}
                    aria-expanded={isOpen}
                  >
                    <div className="faq-page-trigger-left">
                      <Badge tone="neutral">{item.category}</Badge>
                      <span className="faq-page-question">{item.question}</span>
                    </div>
                    <span className="faq-page-chevron" aria-hidden="true">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="faq-page-answer">
                      <div className="faq-answer-text">
                        <RichText text={item.answer} />
                      </div>
                      {(item.where || item.to) && (
                        <div className="row" style={{ gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                          {item.where && (
                            <span className="muted small">Where: {item.where}</span>
                          )}
                          {item.to && (
                            <Link to={item.to} className="small" style={{ fontWeight: 600 }}>
                              Open section →
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </section>
  );
}

// ─── Minimal inline markdown renderer ─────────────────────────────────────────

function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, li) => (
        <span key={li}>
          {li > 0 && <br />}
          <InlineText text={line} />
        </span>
      ))}
    </>
  );
}

function InlineText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code key={i} className="faq-inline-code">
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
