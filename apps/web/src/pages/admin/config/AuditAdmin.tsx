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


export function AuditAdmin() {
  const users = useUsers();
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list });
  const [f, setF] = useState({ entity_type: "", action: "", actor_id: "" });
  const [offset, setOffset] = useState(0);
  const query = { ...f, limit: 100, offset };
  const events = useQuery({ queryKey: ["audit", query], queryFn: () => api.audit(query) });
  const total = events.data?.total ?? 0;
  const branchMap = Object.fromEntries((branches.data ?? []).map((b) => [b.id, b.name]));
  const userMap = Object.fromEntries((users.data ?? []).map((u) => [u.id, u.display_name ?? u.email ?? "Team member"]));
  return (
    <Card title="Audit log">
      <div className="filter-toolbar" style={{ marginBottom: 14 }}>
        <div style={{ flex: "0 1 220px", minWidth: "180px" }}>
          <Input placeholder="Entity type (e.g. deal, document)" value={f.entity_type} onChange={(e) => { setOffset(0); setF({ ...f, entity_type: e.target.value }); }} />
        </div>
        <div style={{ flex: "0 1 220px", minWidth: "180px" }}>
          <Input placeholder="Action prefix (e.g. payment.)" value={f.action} onChange={(e) => { setOffset(0); setF({ ...f, action: e.target.value }); }} />
        </div>
        <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
          <Select value={f.actor_id} onChange={(e) => { setOffset(0); setF({ ...f, actor_id: e.target.value }); }} placeholder="Any user"
            options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? "Team member" }))} />
        </div>
      </div>
      <Table
        rows={events.data?.items}
        columns={[
          { key: "w", header: "When", render: (e) => <DateText value={e.occurred_at} time /> },
          { key: "u", header: "User", render: (e) => userName(users.data, e.actor_id) },
          { key: "a", header: "Action", render: (e) => <strong>{humanize(e.action.replace(/\./g, " "))}</strong> },
          { key: "e", header: "Entity", render: (e) => <span className="small">{humanize(e.entity_type)}</span> },
          {
            key: "d",
            header: "Details",
            render: (e) => (
              <AuditDetails
                changes={e.changes as Record<string, unknown>}
                metadata={e.metadata_ as Record<string, unknown>}
                branches={branchMap}
                users={userMap}
              />
            ),
          },
        ]}
      />
      <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
        <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>Newer</Button>
        <span className="small muted">{total ? `${offset + 1}–${Math.min(offset + 100, total)} of ${total}` : "0"}</span>
        <Button size="sm" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>Older</Button>
      </div>
    </Card>
  );
}

// ---- Tenants (system admin) ----

