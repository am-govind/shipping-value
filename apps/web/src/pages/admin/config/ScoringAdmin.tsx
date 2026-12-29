import { humanize, LAND_TYPES, type GeoUnit } from "@landcrm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { GEO_LEVELS, type GeoLevel } from "../../../components/GeoPicker";
import { AuditDetails } from "../../../components/AuditDetails";
import { userName, useUsers } from "../../../components/TasksPanel";
import { Badge, Button, Card, DateText, Field, Input, KV, LoadingState, Modal, Select, Stat, Table, Tabs, TextArea, useAction } from "../../../components/ui";
import { api, getTenantId, setBranchId, setTenantId } from "../../../lib/api";
import { useMe } from "../../../lib/auth";

const DOC_CATEGORIES = ["ownership", "property", "transaction", "identity", "financial", "internal"] as const;

// ---- Documents ----


export function ScoringAdmin() {
  const factors = useQuery({ queryKey: ["scoring-factors"], queryFn: api.scoring.factors });
  const model = useQuery({ queryKey: ["scoring-model"], queryFn: api.scoring.model });
  const [draft, setDraft] = useState<{ name: string; factors: { key: string; weight: string; params: string }[] } | null>(null);
  const current = draft ?? (model.data && {
    name: model.data.name,
    factors: model.data.factors.map((f) => ({ key: f.key, weight: String(f.weight), params: JSON.stringify(f.params ?? {}) })),
  });
  const save = useAction(
    () => api.scoring.updateModel({ name: current!.name, factors: current!.factors.map((f) => ({ key: f.key, weight: Number(f.weight), params: f.params ? JSON.parse(f.params) : {} })) }),
    { invalidate: [["scoring-model"]], success: "Scoring model saved", onSuccess: () => setDraft(null) },
  );
  if (!current) return <LoadingState label="Loading scoring model…" />;
  const set = (next: typeof current) => setDraft(next);
  const unused = (factors.data ?? []).filter((f) => !current.factors.some((x) => x.key === f.key));
  return (
    <Card title="Deal scoring model">
      <div className="stack">
        <div className="muted small">Each factor scores a recorded fact from 0–100 and explains itself. Missing data is flagged and excluded from coverage rather than guessed.</div>
        <Field label="Model name"><Input value={current.name} onChange={(e) => set({ ...current, name: e.target.value })} /></Field>
        <Table
          rows={current.factors}
          columns={[
            { key: "k", header: "Factor", render: (f) => factors.data?.find((x) => x.key === f.key)?.label ?? f.key },
            { key: "w", header: "Weight", render: (f) => <Input type="number" min={0} step="0.5" value={f.weight} onChange={(e) => set({ ...current, factors: current.factors.map((x) => (x.key === f.key ? { ...x, weight: e.target.value } : x)) })} style={{ width: 90 }} /> },
            { key: "p", header: "Parameters (JSON)", render: (f) => <Input className="mono" value={f.params} onChange={(e) => set({ ...current, factors: current.factors.map((x) => (x.key === f.key ? { ...x, params: e.target.value } : x)) })} /> },
            { key: "x", header: "", render: (f) => <Button size="sm" variant="danger" onClick={() => set({ ...current, factors: current.factors.filter((x) => x.key !== f.key) })}>Remove</Button> },
          ]}
        />
        {unused.length > 0 && (
          <div className="row">
            <Select value="" onChange={(e) => e.target.value && set({ ...current, factors: [...current.factors, { key: e.target.value, weight: "1", params: "{}" }] })} placeholder="Add factor…" options={unused.map((f) => ({ value: f.key, label: f.label }))} style={{ width: 280 }} />
          </div>
        )}
        <div className="row"><Button variant="primary" disabled={!draft || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Card>
  );
}

// ---- Geography ----

