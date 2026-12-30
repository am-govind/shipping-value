import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";

import { Layout } from "./components/Layout";
import { useCapabilities, useMe } from "./lib/auth";
import { ChatProvider } from "./lib/chatSocket";
import { applyDensity, loadUserPrefs } from "./lib/prefs";
import { AdminPage } from "./pages/admin/AdminPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentRedirectPage } from "./pages/DocumentRedirectPage";
import { DealControlCenterPage } from "./pages/deals/DealControlCenterPage";
import { DealsPage } from "./pages/deals/DealsPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { SiteDetailPage } from "./pages/inventory/SiteDetailPage";
import { LeadsPage } from "./pages/LeadsPage";
import { LeadDetailPage } from "./pages/LeadDetailPage";
import { CallReportsPage } from "./pages/CallReportsPage";
import { MapPage } from "./pages/MapPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { OwnersPage } from "./pages/OwnersPage";
import { PropertiesPage } from "./pages/properties/PropertiesPage";
import { PropertyDetailPage } from "./pages/properties/PropertyDetailPage";
import { SiteVisitsPage } from "./pages/SiteVisitsPage";
import { SalesPage } from "./pages/SalesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TasksPage } from "./pages/TasksPage";
import { NoTenantPage } from "./pages/NoTenantPage";
import { FaqPage } from "./pages/FaqPage";
import { MessagesPage } from "./pages/MessagesPage";
import { PartnerPortalPage } from "./pages/PartnerPortalPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { ReportsPage } from "./pages/reports/ReportsPage";
import { WhatsAppShell } from "./pages/whatsapp/WhatsAppShell";
import { OverviewPage as WhatsAppOverviewPage } from "./pages/whatsapp/OverviewPage";
import { WhatsAppChatPage } from "./pages/whatsapp/WhatsAppChatPage";
import { TemplatesPage as WhatsAppTemplatesPage } from "./pages/whatsapp/TemplatesPage";
import { BroadcastsPage as WhatsAppBroadcastsPage } from "./pages/whatsapp/BroadcastsPage";
import { NewBroadcastPage as WhatsAppNewBroadcastPage } from "./pages/whatsapp/NewBroadcastPage";
import { AutomationsPage as WhatsAppAutomationsPage } from "./pages/whatsapp/AutomationsPage";
import { FlowBuilderPage as WhatsAppFlowBuilderPage } from "./pages/whatsapp/FlowBuilderPage";
import { ApiDocsPage, BillingPage, ProfilePage, TransactionsPage } from "./pages/whatsapp/BillingAndAdminPages";

export function App() {
  const me = useMe();
  const caps = useCapabilities();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const prefs = loadUserPrefs(me.id);
    applyDensity(prefs.compactDensity);
    if (me.tenant_id && location.pathname === "/" && prefs.startPage !== "/" && !sessionStorage.getItem("landcrm.landed")) {
      sessionStorage.setItem("landcrm.landed", "1");
      navigate(prefs.startPage, { replace: true });
    } else {
      sessionStorage.setItem("landcrm.landed", "1");
    }
  }, [me.id, me.tenant_id, location.pathname, navigate]);

  if (!me.tenant_id && !me.is_system_admin) return <NoTenantPage />;
  if (!me.tenant_id) {
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<PlatformHome />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="admin/*" element={<AdminPage />} />
          <Route path="*" element={<TenantSelectionPrompt />} />
        </Route>
      </Routes>
    );
  }
  const isPartnerOnly = caps.isChannelPartnerOnly;

  return (
    <ChatProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={isPartnerOnly ? <PartnerPortalPage /> : <DashboardPage />} />
          <Route path="partner" element={<PartnerPortalPage />} />
          <Route path="properties" element={<PropertiesPage />} />
          <Route path="properties/:id" element={<PropertyDetailPage />} />
          <Route path="owners" element={<OwnersPage />} />
          <Route path="deals" element={<DealsPage />} />
          <Route path="deals/:id" element={<DealControlCenterPage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="leads" element={<LeadsPage />} />
          <Route path="leads/:leadId" element={<LeadDetailPage />} />
          <Route path="call-reports" element={<CallReportsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="reports/:section" element={<ReportsPage />} />
          <Route path="integrations" element={<IntegrationsPage />} />
          <Route path="sales" element={<SalesPage />} />
          <Route path="inventory/:id" element={<SiteDetailPage />} />
          <Route path="site-visits" element={<SiteVisitsPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="whatsapp" element={<WhatsAppShell />}>
            <Route index element={<WhatsAppOverviewPage />} />
            <Route path="chat" element={<WhatsAppChatPage />} />
            <Route path="templates" element={<WhatsAppTemplatesPage />} />
            <Route path="broadcast" element={<WhatsAppBroadcastsPage />} />
            <Route path="broadcast/new" element={<WhatsAppNewBroadcastPage />} />
            <Route path="automations" element={<WhatsAppAutomationsPage />} />
            <Route path="automations/:flowId" element={<WhatsAppFlowBuilderPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="transactions" element={<TransactionsPage />} />
            <Route path="api-docs" element={<ApiDocsPage />} />
          </Route>
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="documents/:id" element={<DocumentRedirectPage />} />
          <Route path="admin/*" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ChatProvider>
  );
}

function PlatformHome() {
  return (
    <section className="stack">
      <h1>Platform workspace</h1>
      <p className="muted">Choose a tenant from the top bar to open its CRM, or manage platform tenants.</p>
      <p><Link to="/admin?tab=tenants">Manage tenants</Link></p>
    </section>
  );
}

function TenantSelectionPrompt() {
  return (
    <section className="stack">
      <h1>Select a tenant</h1>
      <p className="muted">CRM records belong to a tenant. Choose one from the top bar to view its workspace.</p>
      <p><Link to="/admin?tab=tenants">Manage tenants</Link></p>
    </section>
  );
}
