import { P } from "@landcrm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { getSavedAccounts, markAccountSignedOut, removeSavedAccount } from "../lib/accountStorage";
import { api, getBranchId, setBranchId, setTenantId } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useWebAuth } from "../lib/webAuth";
import { Badge, Input, Modal } from "./ui";

interface NavItem {
  to: string;
  label: string;
  show: boolean;
  icon: ReactNode;
  badge?: number;
  end?: boolean;
}

const ROUTE_LABELS: Record<string, string> = {
  "": "Dashboard",
  deals: "Deals",
  properties: "Properties",
  owners: "Owners",
  map: "GIS Map",
  inventory: "Site Inventory",
  leads: "Leads",
  sales: "Project Sales",
  "site-visits": "Site Visits",
  tasks: "Tasks",
  messages: "Messages",
  partner: "Partner Portal",
  notifications: "Notifications",
  settings: "Settings",
  faq: "FAQ",
  admin: "Administration",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  dashboard: <Icon d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" />,
  deals: <Icon d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />,
  properties: <Icon d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  owners: <Icon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 14v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />,
  map: <Icon d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4zm7-4v16m8-12v16" />,
  inventory: <Icon d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />,
  sales: <Icon d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />,
  visits: <Icon d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  tasks: <Icon d="M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />,
  messages: <Icon d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  notifications: <Icon d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />,
  help: <Icon d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3 M12 17h.01" />,
  admin: <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />,
  search: <Icon d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35" />,
  menu: <Icon d="M3 12h18M3 6h18M3 18h18" />,
  chevronLeft: <Icon d="M15 18l-6-6 6-6" />,
  chevronRight: <Icon d="M9 18l6-6-6-6" />,
};

export function Layout() {
  const auth = useWebAuth();
  const me = useMe();
  const allowed = useCan();
  const qc = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("lf.sidebar.collapsed") === "1");
  const [branchChoice, setBranchChoice] = useState(() => getBranchId() ?? "");

  useEffect(() => {
    setMobileNavOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const unread = useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: () => api.notifications.list({ unread_only: true, limit: 1 }),
    refetchInterval: 60_000,
    enabled: !!me.tenant_id,
  });
  const messagingEnabled = me.features?.messaging !== false;
  const partnerEnabled = me.features?.partner_portal !== false;
  const salesEnabled = me.features?.project_sales !== false;
  const gisEnabled = me.features?.gis_maps !== false;
  const fieldOpsEnabled = me.features?.field_operations !== false;
  const chatRooms = useQuery({
    queryKey: ["chat", "rooms"],
    queryFn: api.chat.rooms,
    enabled: !!me.tenant_id && !me.is_system_admin && allowed(P.CHAT_READ) && messagingEnabled,
  });
  const chatUnreadTotal = (chatRooms.data ?? []).reduce((sum, r) => sum + r.unread_count, 0);
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list, enabled: !!me.tenant_id && allowed(P.BRANCH_READ) });
  const platformTenants = useQuery({
    queryKey: ["admin-tenants"],
    queryFn: api.admin.tenants,
    enabled: me.is_system_admin,
  });

  const currentTenantName = platformTenants.data?.find((tenant) => tenant.id === me.tenant_id)?.name
    ?? me.memberships.find((membership) => membership.tenant_id === me.tenant_id)?.tenant_name;

  const isSalesperson = me.role_keys.includes("salesperson");
  const isBuilder = me.role_keys.includes("builder");
  const isChannelPartner = me.role_keys.includes("channel_partner") && !me.is_system_admin && !me.role_keys.includes("tenant_admin");
  const inTenantWorkspace = !!me.tenant_id;

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("lf.sidebar.collapsed", next ? "1" : "0");
      return next;
    });
  }

  function switchWorkspace(tenantId: string | null) {
    setTenantId(tenantId);
    setBranchId(null);
    setBranchChoice("");
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "admin-tenants" });
    void qc.invalidateQueries({ queryKey: ["me"] });
  }

  const coreNav: NavItem[] = [
    { to: "/partner", label: "Partner Portal", icon: ICONS.sales, show: inTenantWorkspace && isChannelPartner && allowed(P.PARTNER_PORTAL) && partnerEnabled },
    { to: "/", label: "Dashboard", end: true, icon: ICONS.dashboard, show: inTenantWorkspace && !isChannelPartner && (allowed(P.REPORT_READ) || isSalesperson) },
    { to: "/deals", label: "Deals", icon: ICONS.deals, show: inTenantWorkspace && (allowed(P.DEAL_READ) || isSalesperson) },
    { to: "/properties", label: "Properties", icon: ICONS.properties, show: inTenantWorkspace && allowed(P.PROPERTY_READ) },
    { to: "/owners", label: "Owners", icon: ICONS.owners, show: inTenantWorkspace && allowed(P.OWNER_READ) && !isSalesperson },
    { to: "/map", label: "GIS Map", icon: ICONS.map, show: inTenantWorkspace && allowed(P.PROPERTY_READ) && !isSalesperson && gisEnabled },
  ];

  const opsNav: NavItem[] = [
    { to: "/leads", label: "Leads", icon: ICONS.owners, show: inTenantWorkspace && allowed(P.SALES_READ) && salesEnabled },
    { to: "/sales", label: isSalesperson ? "Inventory" : isBuilder ? "Projects" : "Project sales", icon: ICONS.sales, show: inTenantWorkspace && salesEnabled && ((allowed(P.SALES_READ) && (isSalesperson || !isBuilder)) || isBuilder) },
    { to: "/inventory", label: "Site inventory", icon: ICONS.inventory, show: inTenantWorkspace && allowed(P.INVENTORY_READ) && fieldOpsEnabled },
    { to: "/site-visits", label: "Site visits", icon: ICONS.visits, show: inTenantWorkspace && allowed(P.SITE_VISIT_READ) && fieldOpsEnabled },
    { to: "/tasks", label: "Tasks", icon: ICONS.tasks, show: inTenantWorkspace && allowed(P.TASK_READ) },
  ];

  const isAdmin = [P.USER_MANAGE, P.ROLE_MANAGE, P.WORKFLOW_CONFIGURE, P.DOCUMENT_CONFIGURE, P.SCORING_CONFIGURE, P.AUDIT_READ].some(allowed);
  const sysNav: NavItem[] = [
    { to: "/messages", label: "Messages", icon: ICONS.messages, badge: chatUnreadTotal, show: inTenantWorkspace && !me.is_system_admin && allowed(P.CHAT_READ) && messagingEnabled },
    { to: "/notifications", label: "Notifications", icon: ICONS.notifications, badge: unread.data?.total ?? 0, show: inTenantWorkspace },
    { to: "/admin", label: "Administration", icon: ICONS.admin, show: isAdmin && !isSalesperson && !isBuilder },
    { to: "/faq", label: "FAQ", icon: ICONS.help, show: true },
    { to: "/settings", label: "Settings", icon: ICONS.admin, show: true },
  ];

  const allVisibleNav = useMemo(
    () => [...coreNav, ...opsNav, ...sysNav].filter((n) => n.show),
    [coreNav, opsNav, sysNav],
  );

  const breadcrumbs = useMemo(() => {
    const parts = location.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return [{ label: "Dashboard", to: undefined }];
    return parts.map((seg, idx) => {
      const to = "/" + parts.slice(0, idx + 1).join("/");
      const isLast = idx === parts.length - 1;
      const label = ROUTE_LABELS[seg] ?? (seg.length > 14 ? "Details" : seg);
      return { label, to: isLast ? undefined : to };
    });
  }, [location.pathname]);

  const savedAccounts = getSavedAccounts();
  const otherAccounts = savedAccounts.filter(
    (a) => a.email.toLowerCase() !== (me.email ?? "").toLowerCase(),
  );

  async function logout() {
    if (me.email) removeSavedAccount(me.email);
    setTenantId(null);
    setBranchId(null);
    await auth.logout();
  }

  async function handleFastSwitch(targetEmail: string) {
    setTenantId(null);
    setBranchId(null);
    await auth.login(targetEmail, "login", `${window.location.pathname}${window.location.search}${window.location.hash}`);
  }

  async function handleAddAccount() {
    markAccountSignedOut(me.email);
    setTenantId(null);
    setBranchId(null);
    await auth.logout(`${window.location.origin}/?add_account=1`);
  }

  const name = me.display_name ?? me.email ?? "User";
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileNavOpen ? "open" : ""}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />

      <aside className={`app-sidebar ${collapsed ? "collapsed" : ""} ${mobileNavOpen ? "mobile-open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-brand-row">
          <Link to="/" className="brand-link" title="LandForge CRM">
            <span className="brand-mark">LF</span>
            <span className="brand-text">LandForge CRM</span>
          </Link>
        </div>

        <nav className="sidebar-nav-scroll">
          {coreNav.some((n) => n.show) && (
            <div className="nav-group">
              <div className="nav-group-label">Workspace</div>
              {coreNav.filter((n) => n.show).map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} title={n.label}>
                  <span className="nav-item-icon">{n.icon}</span>
                  <span className="nav-item-label">{n.label}</span>
                </NavLink>
              ))}
            </div>
          )}

          {opsNav.some((n) => n.show) && (
            <div className="nav-group">
              <div className="nav-group-label">Operations</div>
              {opsNav.filter((n) => n.show).map((n) => (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} title={n.label}>
                  <span className="nav-item-icon">{n.icon}</span>
                  <span className="nav-item-label">{n.label}</span>
                </NavLink>
              ))}
            </div>
          )}

          {sysNav.some((n) => n.show) && (
            <div className="nav-group">
              <div className="nav-group-label">System</div>
              {sysNav.filter((n) => n.show).map((n) => (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} title={n.label}>
                  <span className="nav-item-icon">{n.icon}</span>
                  <span className="nav-item-label">{n.label}</span>
                  {!!n.badge && n.badge > 0 && (
                    <span className="nav-item-badge">
                      <Badge tone="danger">{n.badge}</Badge>
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          )}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="collapse-btn" onClick={toggleCollapsed} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? ICONS.chevronRight : <>{ICONS.chevronLeft}<span>Collapse</span></>}
          </button>
        </div>
      </aside>

      <div className="app-content">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="mobile-menu-btn" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">
              {ICONS.menu}
            </button>
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              {breadcrumbs.map((b, i) => (
                <span key={b.label + i} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  {i > 0 && <span className="breadcrumbs-sep">/</span>}
                  {b.to ? <Link to={b.to}>{b.label}</Link> : <span className="breadcrumbs-current">{b.label}</span>}
                </span>
              ))}
            </nav>
          </div>

          <div className="topbar-right">
            <button type="button" className="cmd-trigger" onClick={() => setCmdOpen(true)} title="Quick jump (⌘K)">
              {ICONS.search}
              <span className="cmd-label">Quick jump…</span>
              <kbd className="kbd">⌘K</kbd>
            </button>

            <span className="workspace-pill" title={me.is_system_admin && !me.tenant_id ? "Platform-wide administration" : "Tenant-scoped CRM data"}>
              {me.is_system_admin && !me.tenant_id ? "Platform" : currentTenantName ?? "Company"}
            </span>

            {me.role_keys.includes("tenant_admin") && allowed(P.BRANCH_READ) && (
              <select
                className="topbar-select"
                aria-label="Branch filter"
                value={branchChoice}
                onChange={(e) => {
                  const id = e.target.value;
                  setBranchChoice(id);
                  setBranchId(id || null);
                  qc.invalidateQueries();
                }}
              >
                <option value="">All branches</option>
                {(branches.data ?? []).map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            )}

            {!me.role_keys.includes("tenant_admin") && me.branch_id && (
              <span className="branch-badge">
                {branches.data?.find((branch) => branch.id === me.branch_id)?.name || "Branch"}
              </span>
            )}

            {me.is_system_admin ? (
              <select
                className="topbar-select"
                aria-label="Choose company workspace"
                value={me.tenant_id ?? ""}
                onChange={(e) => switchWorkspace(e.target.value || null)}
              >
                <option value="">Platform workspace</option>
                {(platformTenants.data ?? []).filter((tenant) => tenant.is_active).map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
                ))}
              </select>
            ) : me.memberships.length > 1 && (
              <select
                className="topbar-select"
                aria-label="Choose company workspace"
                value={me.tenant_id ?? ""}
                onChange={(e) => switchWorkspace(e.target.value)}
              >
                {me.memberships.map((m) => (
                  <option key={m.tenant_id} value={m.tenant_id}>{m.tenant_name}</option>
                ))}
              </select>
            )}

            {inTenantWorkspace && (
              <Link to="/notifications" className="notif-icon-btn" aria-label="Notifications" title="Notifications">
                {ICONS.notifications}
                {!!unread.data?.total && unread.data.total > 0 && (
                  <span className="notif-dot">{unread.data.total > 9 ? "9+" : unread.data.total}</span>
                )}
              </Link>
            )}

            <div className="account-menu">
              <button
                className="account-trigger"
                type="button"
                onClick={() => setAccountOpen((open) => !open)}
                aria-haspopup="true"
                aria-expanded={accountOpen}
                aria-label={`Account menu for ${name}`}
              >
                <span className="account-avatar">{initials || "U"}</span>
                <span className="account-name">{name}</span>
              </button>
              {accountOpen && (
                <div className="account-popover">
                  <div className="account-popover-user">
                    <strong>{name}</strong>
                    <span>{me.email}</span>
                    <span className="muted small">
                      {me.memberships.find((m) => m.tenant_id === me.tenant_id)?.tenant_name ||
                        (me.is_system_admin ? "Platform Admin" : "Company Member")}
                    </span>
                  </div>
                  {otherAccounts.length > 0 && (
                    <div className="account-switch-section">
                      <div className="account-popover-subhead">Switch account</div>
                      {otherAccounts.map((acc) => (
                        <button
                          key={acc.email}
                          type="button"
                          className="account-popover-row"
                          onClick={() => handleFastSwitch(acc.email)}
                        >
                          <span className="account-avatar-sm">{acc.avatarInitials}</span>
                          <div className="account-popover-row-text">
                            <strong>{acc.displayName}</strong>
                            <span className="muted small">{acc.email}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  <button type="button" onClick={() => { setAccountOpen(false); navigate("/settings"); }}>
                    Profile &amp; settings
                  </button>
                  <button type="button" onClick={handleAddAccount}>
                    + Add another account
                  </button>
                  <button type="button" style={{ color: "var(--danger)" }} onClick={logout}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="main">
          <Outlet />
        </main>
      </div>

      {cmdOpen && (
        <CommandPalette
          navItems={allVisibleNav}
          onClose={() => setCmdOpen(false)}
          onNavigate={(to) => {
            setCmdOpen(false);
            navigate(to);
          }}
        />
      )}
    </div>
  );
}

function CommandPalette({
  navItems,
  onClose,
  onNavigate,
}: {
  navItems: NavItem[];
  onClose: () => void;
  onNavigate: (to: string) => void;
}) {
  const [q, setQ] = useState("");
  const allowed = useCan();
  const me = useMe();
  const inTenant = !!me.tenant_id;

  const deals = useQuery({
    queryKey: ["cmd-deals", q],
    queryFn: () => api.deals.list({ q: q.trim(), limit: 5 }),
    enabled: inTenant && allowed(P.DEAL_READ) && q.trim().length >= 2,
  });
  const props = useQuery({
    queryKey: ["cmd-props", q],
    queryFn: () => api.properties.list({ q: q.trim(), limit: 5 }),
    enabled: inTenant && allowed(P.PROPERTY_READ) && q.trim().length >= 2,
  });

  const filteredNav = navItems.filter((n) => n.label.toLowerCase().includes(q.toLowerCase()));

  return (
    <Modal title="Quick jump" onClose={onClose}>
      <Input
        autoFocus
        placeholder="Search pages, deals, or properties…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="cmd-list">
        {filteredNav.length > 0 && (
          <>
            <div className="cmd-section-title">Pages</div>
            {filteredNav.map((n) => (
              <button key={n.to} type="button" className="cmd-item" onClick={() => onNavigate(n.to)}>
                <span className="row" style={{ gap: 10 }}>
                  {n.icon}
                  <strong>{n.label}</strong>
                </span>
                <span className="muted small">{n.to}</span>
              </button>
            ))}
          </>
        )}
        {(deals.data?.items?.length ?? 0) > 0 && (
          <>
            <div className="cmd-section-title">Deals</div>
            {deals.data!.items.map((d) => (
              <button key={d.id} type="button" className="cmd-item" onClick={() => onNavigate(`/deals/${d.id}`)}>
                <span><strong>{d.title}</strong> <span className="muted small mono">{d.code}</span></span>
                <span className="muted small">Deal</span>
              </button>
            ))}
          </>
        )}
        {(props.data?.items?.length ?? 0) > 0 && (
          <>
            <div className="cmd-section-title">Properties</div>
            {props.data!.items.map((p) => (
              <button key={p.id} type="button" className="cmd-item" onClick={() => onNavigate(`/properties/${p.id}`)}>
                <span><strong>{p.name}</strong> <span className="muted small mono">{p.code}</span></span>
                <span className="muted small">Property</span>
              </button>
            ))}
          </>
        )}
        {filteredNav.length === 0 && !deals.data?.items?.length && !props.data?.items?.length && (
          <div className="empty" style={{ marginTop: 8 }}>No matching pages or records.</div>
        )}
      </div>
    </Modal>
  );
}
