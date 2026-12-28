import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { GEO_LEVELS } from "../../components/GeoPicker";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  LoadingState,
  Modal,
  Stat,
  TextArea,
  useAction,
} from "../../components/ui";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";

const MODULE_LABELS: { key: string; label: string; description: string }[] = [
  { key: "messaging", label: "Team Messaging & Deal Discuss", description: "Org chat rooms, attachments, @mentions & bot posts" },
  { key: "custom_workflows", label: "Custom Workflow Authoring", description: "Create and publish tenant-owned deal workflows" },
  { key: "partner_portal", label: "Channel Partner Portal", description: "External broker lead submission & commission tracking" },
  { key: "project_sales", label: "Project Sales & CLP Billing", description: "Projects, units, reservations, bookings & demand notes" },
  { key: "pdf_exports", label: "Branded PDF Exports", description: "Demand Notes, Investment Memos & Due Diligence PDFs" },
  { key: "deal_scoring", label: "Deal Scoring & Models", description: "Automated deal scoring & weight configuration" },
  { key: "gis_maps", label: "GIS Maps & Geometry", description: "Map layers, parcel tracing & geometry uploads" },
  { key: "field_operations", label: "Field Operations", description: "Site visits, site inventory & offline mobile sync" },
];

export function SettingsAdmin() {
  const me = useMe();
  const tenant = useQuery({ queryKey: ["tenant"], queryFn: api.tenant.get });

  const [profileDraft, setProfileDraft] = useState<Record<string, string> | null>(null);
  const [bankDraft, setBankDraft] = useState<Record<string, string> | null>(null);
  const [termsDraft, setTermsDraft] = useState<Record<string, string> | null>(null);
  const [salesDraft, setSalesDraft] = useState<Record<string, string> | null>(null);
  const [modulesModalOpen, setModulesModalOpen] = useState(false);

  const settings = tenant.data?.settings ?? {};
  const rawProfile = (settings.company_profile as Record<string, string> | undefined) ?? {};
  const rawBank = (settings.bank_details as Record<string, string> | undefined) ?? {};

  const currentProfile = profileDraft ?? {
    legal_name: rawProfile.legal_name ?? tenant.data?.name ?? "",
    gstin: rawProfile.gstin ?? "",
    rera_number: rawProfile.rera_number ?? "",
    support_email: rawProfile.support_email ?? "",
    support_phone: rawProfile.support_phone ?? "",
    address: rawProfile.address ?? "",
  };

  const currentBank = bankDraft ?? {
    account_name: rawBank.account_name ?? "",
    bank_name: rawBank.bank_name ?? "",
    account_number: rawBank.account_number ?? "",
    ifsc: rawBank.ifsc ?? "",
    upi_id: rawBank.upi_id ?? "",
  };

  const currentTerms = termsDraft ?? me.terminology;

  const currentSales = salesDraft ?? {
    gst_percent: String(settings.gst_percent ?? "0"),
    lead_attribution_days: String(settings.lead_attribution_days ?? "60"),
    demand_due_days: String(settings.demand_due_days ?? "14"),
  };

  const saveProfile = useAction(
    () => api.tenant.updateSettings({ company_profile: currentProfile }),
    { invalidate: [["tenant"]], success: "Organization profile saved", onSuccess: () => setProfileDraft(null) },
  );

  const saveBank = useAction(
    () => api.tenant.updateSettings({ bank_details: currentBank }),
    { invalidate: [["tenant"]], success: "Bank & UPI details saved", onSuccess: () => setBankDraft(null) },
  );

  const saveTerms = useAction(
    () => api.tenant.updateSettings({ terminology: currentTerms }),
    { invalidate: [["tenant"], ["me"]], success: "Regional terminology saved", onSuccess: () => setTermsDraft(null) },
  );

  const saveSales = useAction(
    () =>
      api.tenant.updateSettings({
        gst_percent: currentSales.gst_percent,
        lead_attribution_days: Number(currentSales.lead_attribution_days),
        demand_due_days: Number(currentSales.demand_due_days),
      }),
    { invalidate: [["tenant"]], success: "Sales & billing defaults saved", onSuccess: () => setSalesDraft(null) },
  );

  if (tenant.isLoading) return <LoadingState label="Loading company settings…" />;

  const features = me.features ?? {};
  const enabledModules = MODULE_LABELS.filter((m) => features[m.key] !== false);
  const salesEnabled = features.project_sales !== false;

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* Overview Strip */}
      <div className="grid grid-3">
        <Stat
          label="Organization"
          value={tenant.data?.name ?? "—"}
          tone="neutral"
          hint={`${tenant.data?.default_currency ?? "INR"} · ${tenant.data?.country_code ?? "IN"} · ${tenant.data?.slug ?? ""}`}
        />
        <Stat
          label="Billing & Attribution"
          value={`${currentSales.gst_percent}% GST`}
          tone="neutral"
          hint={`${currentSales.lead_attribution_days}d broker attribution · ${currentSales.demand_due_days}d due`}
        />
        <Stat
          label="Enabled Modules"
          value={`${enabledModules.length} / ${MODULE_LABELS.length}`}
          tone={enabledModules.length === MODULE_LABELS.length ? "success" : "warning"}
          hint="Configured by System Administrator"
          onClick={() => setModulesModalOpen(true)}
        />
      </div>

      {/* Card 1: Organization Profile & Branding */}
      <Card
        title="Organization profile & branding"
        actions={<Badge tone="neutral">{tenant.data?.default_currency ?? "INR"} · {tenant.data?.country_code ?? "IN"}</Badge>}
      >
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Legal entity details used across exported PDFs (CLP Demand Notes, Deal Investment Memos) and buyer communications.
          </p>
          <div className="grid grid-3">
            <Field label="Registered / legal name">
              <Input
                value={currentProfile.legal_name}
                onChange={(e) => setProfileDraft({ ...currentProfile, legal_name: e.target.value })}
                placeholder="e.g. Demo Land Company Pvt. Ltd."
              />
            </Field>
            <Field label="GSTIN">
              <Input
                value={currentProfile.gstin}
                onChange={(e) => setProfileDraft({ ...currentProfile, gstin: e.target.value })}
                placeholder="e.g. 23AAACD1234F1Z5"
              />
            </Field>
            <Field label="Company RERA / Reg. No.">
              <Input
                value={currentProfile.rera_number}
                onChange={(e) => setProfileDraft({ ...currentProfile, rera_number: e.target.value })}
                placeholder="Optional default RERA ID"
              />
            </Field>
          </div>
          <div className="grid grid-2">
            <Field label="Accounts / support email">
              <Input
                type="email"
                value={currentProfile.support_email}
                onChange={(e) => setProfileDraft({ ...currentProfile, support_email: e.target.value })}
                placeholder="accounts@company.com"
              />
            </Field>
            <Field label="Support phone">
              <Input
                value={currentProfile.support_phone}
                onChange={(e) => setProfileDraft({ ...currentProfile, support_phone: e.target.value })}
                placeholder="+91 755 000 0000"
              />
            </Field>
          </div>
          <Field label="Registered office address">
            <TextArea
              rows={2}
              value={currentProfile.address}
              onChange={(e) => setProfileDraft({ ...currentProfile, address: e.target.value })}
              placeholder="Plot / Building, Street, City, State, PIN"
            />
          </Field>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" disabled={!profileDraft || saveProfile.isPending} onClick={() => saveProfile.mutate(undefined)}>
              {saveProfile.isPending ? "Saving…" : "Save profile"}
            </Button>
            {profileDraft && (
              <Button onClick={() => setProfileDraft(null)}>Discard</Button>
            )}
          </div>
        </div>
      </Card>

      {/* Card 2: Bank & UPI Collection Details */}
      <Card
        title="Bank & UPI collection details"
        actions={<Badge tone="info">Shown on CLP Demand Note PDFs</Badge>}
      >
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Escrow or designated collection account details printed in the Payment Instructions section of generated CLP Demand Note PDFs.
          </p>
          <div className="grid grid-2">
            <Field label="Beneficiary / account name">
              <Input
                value={currentBank.account_name}
                onChange={(e) => setBankDraft({ ...currentBank, account_name: e.target.value })}
                placeholder="e.g. Demo Land Company Escrow A/C"
              />
            </Field>
            <Field label="Bank & branch name">
              <Input
                value={currentBank.bank_name}
                onChange={(e) => setBankDraft({ ...currentBank, bank_name: e.target.value })}
                placeholder="e.g. HDFC Bank, MP Nagar Branch"
              />
            </Field>
          </div>
          <div className="grid grid-3">
            <Field label="Account number">
              <Input
                value={currentBank.account_number}
                onChange={(e) => setBankDraft({ ...currentBank, account_number: e.target.value })}
                placeholder="e.g. 50200084912345"
              />
            </Field>
            <Field label="IFSC code">
              <Input
                value={currentBank.ifsc}
                onChange={(e) => setBankDraft({ ...currentBank, ifsc: e.target.value.toUpperCase() })}
                placeholder="e.g. HDFC0000246"
              />
            </Field>
            <Field label="UPI ID">
              <Input
                value={currentBank.upi_id}
                onChange={(e) => setBankDraft({ ...currentBank, upi_id: e.target.value })}
                placeholder="e.g. company.escrow@hdfcbank"
              />
            </Field>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" disabled={!bankDraft || saveBank.isPending} onClick={() => saveBank.mutate(undefined)}>
              {saveBank.isPending ? "Saving…" : "Save bank details"}
            </Button>
            {bankDraft && (
              <Button onClick={() => setBankDraft(null)}>Discard</Button>
            )}
          </div>
        </div>
      </Card>

      {/* Card 3: Regional Geography Terminology */}
      <Card title="Regional geography terminology">
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Region names differ across states (e.g. Tehsil, Taluka, Mandal, Hobli). These labels are used across Properties, Deals, and Geography.
          </p>
          <div className="grid grid-4">
            {GEO_LEVELS.map((l) => (
              <Field key={l} label={`Label for ${l}`}>
                <Input
                  value={currentTerms[l] ?? ""}
                  onChange={(e) => setTermsDraft({ ...currentTerms, [l]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" disabled={!termsDraft || saveTerms.isPending} onClick={() => saveTerms.mutate(undefined)}>
              {saveTerms.isPending ? "Saving…" : "Save terminology"}
            </Button>
            {termsDraft && (
              <Button onClick={() => setTermsDraft(null)}>Discard</Button>
            )}
          </div>
        </div>
      </Card>

      {/* Card 4: Project Sales & Billing Defaults */}
      {salesEnabled && (
        <Card title="Project sales & billing defaults">
          <div className="stack" style={{ gap: 14 }}>
            <p className="muted small" style={{ margin: 0 }}>
              Default tax calculation, partner lead attribution window, and payment due window for newly issued CLP demand notes.
            </p>
            <div className="grid grid-3">
              <Field label="GST / tax rate (%)">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={currentSales.gst_percent}
                  onChange={(e) => setSalesDraft({ ...currentSales, gst_percent: e.target.value })}
                />
              </Field>
              <Field label="Broker lead attribution (days)">
                <Input
                  type="number"
                  min="1"
                  max="90"
                  step="1"
                  value={currentSales.lead_attribution_days}
                  onChange={(e) => setSalesDraft({ ...currentSales, lead_attribution_days: e.target.value })}
                />
              </Field>
              <Field label="Demand note due (days)">
                <Input
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  value={currentSales.demand_due_days}
                  onChange={(e) => setSalesDraft({ ...currentSales, demand_due_days: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Button variant="primary" disabled={!salesDraft || saveSales.isPending} onClick={() => saveSales.mutate(undefined)}>
                {saveSales.isPending ? "Saving…" : "Save sales settings"}
              </Button>
              {salesDraft && (
                <Button onClick={() => setSalesDraft(null)}>Discard</Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Card 5: Enabled Platform Modules (Read-Only) */}
      <Card
        title="Enabled platform modules"
        actions={<Badge tone="neutral">Managed by System Admin</Badge>}
      >
        <div className="stack" style={{ gap: 12 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Platform capabilities enabled for {tenant.data?.name ?? "your organization"}. Contact your System Administrator to enable or disable modules.
          </p>
          <div className="grid grid-2" style={{ gap: 10 }}>
            {MODULE_LABELS.map((m) => {
              const on = features[m.key] !== false;
              return (
                <div
                  key={m.key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    background: "var(--surface)",
                  }}
                >
                  <div>
                    <strong style={{ display: "block", fontSize: 13 }}>{m.label}</strong>
                    <span className="muted small">{m.description}</span>
                  </div>
                  <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {modulesModalOpen && (
        <Modal title="Enabled platform modules" onClose={() => setModulesModalOpen(false)}>
          <div className="stack" style={{ gap: 10 }}>
            {MODULE_LABELS.map((m) => {
              const on = features[m.key] !== false;
              return (
                <div key={m.key} className="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                  <div>
                    <strong>{m.label}</strong>
                    <div className="muted small">{m.description}</div>
                  </div>
                  <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
                </div>
              );
            })}
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
              <Button onClick={() => setModulesModalOpen(false)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
