import { P } from "@landcrm/domain";
import { useSearchParams } from "react-router-dom";

import { Button, PageHeader } from "../components/ui";
import { useCan, useCapabilities, useMe } from "../lib/auth";
import { Billing } from "./sales/BillingTab";
import { Brokers } from "./sales/BrokersTab";
import { Projects } from "./sales/ProjectsTab";
import { Reservations } from "./sales/ReservationsTab";

type Tab = "projects" | "brokers" | "reservations" | "billing";


function SalesSectionIcon({ name }: { name: Tab }) {
  const props = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "projects":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
    case "brokers":
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case "reservations":
      return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>;
    case "billing":
      return <svg {...props}><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>;
  }
}

export function SalesPage() {
  const allowed = useCan();
  const me = useMe();
  const caps = useCapabilities();
  const [searchParams, setSearchParams] = useSearchParams();
  const isBuilder = caps.salesSurface === "projects";
  const isSalesperson = caps.salesSurface === "inventory";
  const requestedTab = searchParams.get("tab") as Tab | null;

  const sections: {
    key: Tab;
    label: string;
    tag: string;
    tone: "dir" | "crm" | "gov";
    description: string;
  }[] = (
    [
      {
        key: "projects" as const,
        label: "Projects & units",
        tag: "Inventory",
        tone: "dir" as const,
        description: "Browse converted developments, visual unit availability grids, pricing specs, and branch assignments.",
      },
      {
        key: "brokers" as const,
        label: "Channel partners",
        tag: "Brokers",
        tone: "crm" as const,
        description: "Register real estate brokers, manage referral codes, portal invitations, and commission payouts.",
      },
      {
        key: "reservations" as const,
        label: "Reservations",
        tag: "Holds & Bookings",
        tone: "gov" as const,
        description: "Review active unit holds, approve token reservations, and manage confirmed buyer bookings.",
      },
      {
        key: "billing" as const,
        label: "CLP billing",
        tag: "Demand Notes",
        tone: "crm" as const,
        description: "Configure construction-linked milestones, issue GST demand notes, export PDFs, and verify receipts.",
      },
    ] as const
  ).filter((item) => {
    if (item.key === "brokers" && me.features?.partner_portal === false) return false;
    if (isBuilder || isSalesperson) return item.key === "projects";
    return true;
  });

  if (!allowed(P.SALES_READ) && !allowed(P.PROJECT_WRITE)) {
    return <PageHeader title="Project sales" subtitle="You do not have access to project sales." />;
  }

  const singleSection = sections.length === 1 ? sections[0]! : null;
  const activeSection = singleSection ?? (requestedTab ? sections.find((s) => s.key === requestedTab) ?? null : null);

  if (!activeSection) {
    return (
      <div className="stack" style={{ gap: "22px" }}>
        <PageHeader
          title="Project sales"
          subtitle="Select an area below to manage converted projects, channel partners, reservations, and construction-linked billing."
        />
        <section className="admin-dir-group sales-dir-wrap">
          <div className="admin-dir-group-head">
            <h2 className="admin-dir-heading">Sales &amp; Billing Workspace</h2>
            <span className="admin-dir-count">{sections.length}</span>
          </div>
          <div className="sales-dir-grid">
            {sections.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`admin-dir-tile sales-dir-tile admin-dir-tile--${s.tone}`}
                onClick={() => setSearchParams({ tab: s.key })}
              >
                <div className="admin-dir-tile-top">
                  <span className={`admin-dir-tile-icon admin-dir-tile-icon--${s.tone}`} aria-hidden="true">
                    <SalesSectionIcon name={s.key} />
                  </span>
                  <span className="admin-dir-tile-tag">{s.tag}</span>
                </div>
                <div className="admin-dir-tile-body">
                  <div className="admin-dir-tile-title">
                    <span>{s.label}</span>
                    <span className="admin-dir-tile-arrow" aria-hidden="true">→</span>
                  </div>
                  <div className="admin-dir-tile-desc">{s.description}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const tab = activeSection.key;
  const title = isSalesperson ? "Inventory" : isBuilder ? "Projects" : activeSection.label;
  const subtitle = isSalesperson
    ? "View units assigned to you in your branch."
    : isBuilder
      ? "Review projects and convert closed acquisition deals."
      : `Project sales · ${activeSection.description}`;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          !singleSection ? (
            <Button size="sm" onClick={() => setSearchParams({})}>
              ← All project sales
            </Button>
          ) : undefined
        }
      />
      {tab === "projects" && <Projects canWrite={allowed(P.SALES_WRITE)} canConvert={allowed(P.PROJECT_WRITE)} />}
      {tab === "brokers" && <Brokers canWrite={allowed(P.SALES_WRITE)} />}
      {tab === "reservations" && <Reservations canApprove={allowed(P.SALES_APPROVE)} />}
      {tab === "billing" && <Billing canWrite={allowed(P.BILLING_WRITE)} canApprove={allowed(P.SALES_APPROVE)} />}
    </div>
  );
}
