import { P } from "@landcrm/domain";
import { useQueries, useQuery } from "@tanstack/react-query";

import { api } from "../lib/api";
import { useCan, useCapabilities, useMe } from "../lib/auth";
import { loadUserPrefs } from "../lib/prefs";
import { AccountsDashboard } from "./dashboards/AccountsDashboard";
import { BrokerDashboard } from "./dashboards/BrokerDashboard";
import { BuilderDashboard } from "./dashboards/BuilderDashboard";
import { SalespersonDashboard } from "./dashboards/SalespersonDashboard";
import { StandardDashboard } from "./dashboards/StandardDashboard";

export function DashboardPage() {
  const allowed = useCan();
  const me = useMe();
  const prefs = loadUserPrefs(me.id);
  const caps = useCapabilities();

  const dash = useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard, enabled: allowed(P.REPORT_READ) });
  const propSummary = useQuery({
    queryKey: ["properties", "dash-summary"],
    queryFn: () => api.properties.list({ limit: 200 }),
    enabled: allowed(P.REPORT_READ) && allowed(P.PROPERTY_READ),
  });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects, enabled: caps.canViewSalesProjects });
  const salesLeads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads, enabled: caps.canViewSalesLeads });
  const unitQueries = useQueries({
    queries: (projects.data ?? []).map((project) => ({
      queryKey: ["sales", "units", project.id],
      queryFn: () => api.sales.units(project.id),
      enabled: caps.canViewSalesProjects,
    })),
  });
  const myTasks = useQuery({ queryKey: ["tasks", "mine-open"], queryFn: () => api.tasks.list({ mine: true, status: ["open", "in_progress", "blocked"], limit: 10 }) });
  const visits = useQuery({
    queryKey: ["site-visits", "upcoming"],
    queryFn: () => api.siteVisits.list({ mine: true, status: ["scheduled"], starts_after: new Date().toISOString(), limit: 5 }),
    enabled: allowed(P.SITE_VISIT_READ),
  });
  const demandNotes = useQuery({ queryKey: ["sales", "demand-notes"], queryFn: api.sales.demandNotes, enabled: caps.canReviewBranchReceipts });
  const receiptQueries = useQueries({
    queries: (demandNotes.data ?? []).map((note) => ({
      queryKey: ["sales", "receipts", note.id],
      queryFn: () => api.sales.receipts(note.id),
      enabled: caps.canReviewBranchReceipts,
    })),
  });

  switch (caps.dashboardKind) {
    case "accounts":
      return <AccountsDashboard demandNotes={demandNotes} receiptQueries={receiptQueries} highlightOverdue={prefs.highlightOverdue} />;
    case "salesperson":
      return <SalespersonDashboard projects={projects} salesLeads={salesLeads} unitQueries={unitQueries} myTasks={myTasks} visits={visits} highlightOverdue={prefs.highlightOverdue} />;
    case "builder":
      return <BuilderDashboard projects={projects} unitQueries={unitQueries} myTasks={myTasks} dash={dash} highlightOverdue={prefs.highlightOverdue} />;
    case "broker":
      return <BrokerDashboard projects={projects} unitQueries={unitQueries} visits={visits} dash={dash} highlightOverdue={prefs.highlightOverdue} />;
    default:
      return <StandardDashboard dash={dash} propSummary={propSummary} myTasks={myTasks} visits={visits} highlightOverdue={prefs.highlightOverdue} />;
  }
}
