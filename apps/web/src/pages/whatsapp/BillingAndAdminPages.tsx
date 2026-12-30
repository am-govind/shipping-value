import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from "../../components/ui";
import { api } from "../../lib/api";

export function ProfilePage() {
  const qc = useQueryClient();
  const { data: acc } = useQuery({ queryKey: ["whatsapp", "profile"], queryFn: () => api.whatsapp.profile() });

  const [businessName, setBusinessName] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [displayPhone, setDisplayPhone] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [autoTopup, setAutoTopup] = useState(false);

  useEffect(() => {
    if (acc) {
      setBusinessName(acc.business_name);
      setWabaId(acc.waba_id ?? "");
      setPhoneNumberId(acc.phone_number_id ?? "");
      setDisplayPhone(acc.display_phone_number ?? "");
      setVerifyToken(acc.webhook_verify_token);
      setAutoTopup(acc.auto_topup_enabled);
    }
  }, [acc]);

  const saveMut = useMutation({
    mutationFn: () =>
      api.whatsapp.updateProfile({
        business_name: businessName,
        waba_id: wabaId || null,
        phone_number_id: phoneNumberId || null,
        display_phone_number: displayPhone || null,
        access_token: accessToken || undefined,
        app_secret: appSecret || undefined,
        webhook_verify_token: verifyToken || undefined,
        auto_topup_enabled: autoTopup,
      }),
    onSuccess: () => {
      setAccessToken("");
      setAppSecret("");
      qc.invalidateQueries({ queryKey: ["whatsapp", "profile"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "overview"] });
    },
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="WhatsApp Business Profile"
        subtitle="Connect your Meta WhatsApp Business Account (WABA)"
        actions={<Badge tone={acc?.status === "connected" ? "success" : "warning"}>{acc?.status ?? "disconnected"}</Badge>}
      />

      <Card title="Meta Cloud API Credentials">
        <div className="stack" style={{ gap: "12px" }}>
          <div className="grid grid-2">
            <Field label="Business Name">
              <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
            </Field>
            <Field label="Display Phone Number">
              <Input placeholder="+91 70481 36875" value={displayPhone} onChange={(e) => setDisplayPhone(e.target.value)} />
            </Field>
            <Field label="Meta WABA ID">
              <Input placeholder="123456789012345" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
            </Field>
            <Field label="Phone Number ID">
              <Input placeholder="987654321098765" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} />
            </Field>
          </div>
          <Field label={`Permanent System User Access Token ${acc?.has_access_token ? "(configured — leave blank to keep)" : ""}`}>
            <Input type="password" placeholder="EAAG..." value={accessToken} onChange={(e) => setAccessToken(e.target.value)} />
          </Field>
          <div className="grid grid-2">
            <Field label={`Meta App Secret ${acc?.has_app_secret ? "(configured)" : "(optional HMAC verification)"}`}>
              <Input type="password" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
            </Field>
            <Field label="Webhook Verify Token">
              <Input value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} />
            </Field>
          </div>
          <label className="row" style={{ gap: "8px", alignItems: "center", fontSize: "13px" }}>
            <input type="checkbox" checked={autoTopup} onChange={(e) => setAutoTopup(e.target.checked)} />
            Enable automatic credit top-up when balance runs low
          </label>
          <div className="row" style={{ gap: "8px" }}>
            <Button variant="primary" onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
              {saveMut.isPending ? "Saving..." : "Save & Connect"}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function BillingPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState("500.00");

  const { data: billing, refetch } = useQuery({
    queryKey: ["whatsapp", "billing"],
    queryFn: () => api.whatsapp.billing(),
  });

  const topupMut = useMutation({
    mutationFn: () => api.whatsapp.addCredits({ amount: topupAmount, description: "Manual credit top-up" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "billing"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "transactions"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "overview"] });
      setTopupOpen(false);
    },
  });

  const usage = (billing?.usage ?? []).filter((r) => {
    if (catFilter && r.category !== catFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        (r.broadcast_name ?? "").toLowerCase().includes(q) ||
        (r.template_name ?? "").toLowerCase().includes(q) ||
        r.recipient.toLowerCase().includes(q) ||
        r.message.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Billing"
        subtitle="Credits, usage, and spend"
        actions={<Button variant="primary" onClick={() => setTopupOpen(true)}>+ Add credits</Button>}
      />

      <div className="grid grid-3">
        <Card>
          <div className="stack" style={{ gap: "8px" }}>
            <span className="muted" style={{ fontSize: "11px", fontWeight: 700 }}>AVAILABLE</span>
            <strong style={{ fontSize: "24px" }}>{billing?.account.credit_balance ?? "0.00"} {billing?.account.currency ?? "INR"}</strong>
            <Button variant="primary" onClick={() => setTopupOpen(true)}>Add credits</Button>
          </div>
        </Card>
        <Card>
          <div className="stack" style={{ gap: "8px" }}>
            <span className="muted" style={{ fontSize: "11px", fontWeight: 700 }}>USED</span>
            <strong style={{ fontSize: "24px" }}>{billing?.account.used_credits ?? "0.00"} {billing?.account.currency ?? "INR"}</strong>
            <span className="muted" style={{ fontSize: "12px" }}>
              {billing?.account.auto_topup_enabled ? "Auto top-up keeps you covered." : "Auto top-up is off."}
            </span>
          </div>
        </Card>
        <Card title="Category Breakdown">
          <div className="stack" style={{ gap: "6px", fontSize: "13px" }}>
            {(["MARKETING", "UTILITY", "AUTHENTICATION"] as const).map((cat) => (
              <div key={cat} className="row" style={{ justifyContent: "space-between" }}>
                <span>{cat} ({billing?.breakdown[cat]?.count ?? 0} msgs)</span>
                <strong>{billing?.breakdown[cat]?.spend ?? "0.00"}</strong>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card
        title="Billing table"
        actions={<Button onClick={() => refetch()}>Refresh</Button>}
      >
        <div className="row" style={{ gap: "10px", marginBottom: "12px" }}>
          <div style={{ flex: 1 }}>
            <Input placeholder="Search broadcast, template, recipient..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select
            value={catFilter}
            placeholder="All Categories"
            onChange={(e) => setCatFilter(e.target.value)}
            options={["MARKETING", "UTILITY", "AUTHENTICATION"]}
          />
        </div>
        <Table
          columns={[
            { key: "date", header: "Date", render: (r) => new Date(r.created_at).toLocaleString() },
            { key: "bc", header: "Broadcast Name", render: (r) => r.broadcast_name || "—" },
            { key: "tpl", header: "Template Name", render: (r) => r.template_name || "—" },
            { key: "rec", header: "Recipient", render: (r) => r.recipient_name ? `${r.recipient_name} (${r.recipient})` : r.recipient },
            { key: "msg", header: "Message", render: (r) => r.message },
            { key: "cost", header: "Cost", render: (r) => `${r.cost}` },
            { key: "status", header: "Status", render: (r) => <Badge tone={r.status === "failed" ? "danger" : "success"}>{r.status}</Badge> },
          ]}
          rows={usage}
          empty="No billable messages recorded yet."
        />
      </Card>

      {topupOpen && (
        <Modal title="Add WhatsApp Credits" onClose={() => setTopupOpen(false)}>
          <div className="stack" style={{ gap: "12px" }}>
            <Field label="Amount">
              <Input value={topupAmount} onChange={(e) => setTopupAmount(e.target.value)} />
            </Field>
            <Button variant="primary" onClick={() => topupMut.mutate()} disabled={topupMut.isPending}>
              {topupMut.isPending ? "Adding..." : "Confirm Top-up"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function TransactionsPage() {
  const { data: txs = [] } = useQuery({
    queryKey: ["whatsapp", "transactions"],
    queryFn: () => api.whatsapp.transactions(),
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader title="Transactions" subtitle="WhatsApp credit top-ups and message debits" />
      <Card>
        <Table
          columns={[
            { key: "date", header: "Date", render: (t) => new Date(t.created_at).toLocaleString() },
            { key: "kind", header: "Type", render: (t) => <Badge tone={t.kind === "credit_topup" ? "success" : "info"}>{t.kind}</Badge> },
            { key: "desc", header: "Description", render: (t) => t.description },
            { key: "amt", header: "Amount", render: (t) => <strong>{t.amount}</strong> },
            { key: "bal", header: "Balance After", render: (t) => t.balance_after },
            { key: "ref", header: "Reference", render: (t) => t.reference || "—" },
          ]}
          rows={txs}
          empty="No transactions yet."
        />
      </Card>
    </div>
  );
}

export function ApiDocsPage() {
  const { data: docs } = useQuery({
    queryKey: ["whatsapp", "api-docs"],
    queryFn: () => api.whatsapp.apiDocs(),
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader title="API Docs" subtitle="Meta Webhook configuration and REST endpoints" />
      <Card title="Meta Webhook Configuration">
        <div className="stack" style={{ gap: "8px", fontSize: "13px" }}>
          <div><strong>Callback URL:</strong> <code>{docs?.webhook_url ?? "..."}</code></div>
          <div><strong>Verify Token:</strong> <code>{docs?.verify_token ?? "..."}</code></div>
          <div><strong>WABA ID:</strong> <code>{docs?.waba_id ?? "Not connected"}</code></div>
          <div><strong>Phone Number ID:</strong> <code>{docs?.phone_number_id ?? "Not connected"}</code></div>
        </div>
      </Card>
      <Card title="REST Integration Endpoints">
        <div className="stack" style={{ gap: "8px", fontSize: "13px" }}>
          <div><strong>Send 1:1 Message / Template:</strong> <code>POST {docs?.send_endpoint ?? "..."}</code></div>
          <div><strong>Send Broadcast:</strong> <code>POST {docs?.broadcast_endpoint ?? "..."}</code></div>
        </div>
      </Card>
    </div>
  );
}
