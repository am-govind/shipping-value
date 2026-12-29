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


export function GeographyAdmin() {
  const me = useMe();
  const qc = useQueryClient();
  const [path, setPath] = useState<GeoUnit[]>([]);
  const level: GeoLevel | undefined = GEO_LEVELS[path.length];
  const parent = path[path.length - 1];
  const units = useQuery({ queryKey: ["geo-units", level, parent?.id], queryFn: () => api.geo.list({ level, parent_id: parent?.id }), enabled: !!level });
  const [v, setV] = useState({ name: "", local_name: "", code: "" });
  const add = useAction(() => api.geo.create({ level, parent_id: parent?.id, name: v.name, local_name: v.local_name || undefined, code: v.code || undefined }), {
    success: "Added",
    onSuccess: () => { setV({ name: "", local_name: "", code: "" }); qc.invalidateQueries({ queryKey: ["geo-units"] }); },
  });
  return (
    <Card title="Geography">
      <div className="row" style={{ marginBottom: 12 }}>
        <Button size="sm" variant="ghost" onClick={() => setPath([])}>All {me.terminology.state}s</Button>
        {path.map((u, i) => (
          <span key={u.id} className="row">› <Button size="sm" variant="ghost" onClick={() => setPath(path.slice(0, i + 1))}>{u.name}</Button></span>
        ))}
      </div>
      {level ? (
        <>
          <Table
            rows={units.data}
            empty={`No ${me.terminology[level].toLowerCase()} entries yet.`}
            onRowClick={GEO_LEVELS[path.length + 1] ? (u) => setPath([...path, u]) : undefined}
            columns={[
              { key: "n", header: me.terminology[level], render: (u) => u.name },
              { key: "l", header: "Local name", render: (u) => u.local_name ?? "" },
              { key: "c", header: "Code", render: (u) => u.code ?? "" },
              { key: "s", header: "", render: (u) => (u.tenant_id === null ? <Badge>shared</Badge> : "") },
            ]}
          />
          <form className="row" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
            <Input required placeholder={`New ${me.terminology[level].toLowerCase()}`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} style={{ width: 220 }} />
            <Input placeholder="Local name" value={v.local_name} onChange={(e) => setV({ ...v, local_name: e.target.value })} style={{ width: 180 }} />
            <Input placeholder="Code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} style={{ width: 120 }} />
            <Button>Add</Button>
          </form>
        </>
      ) : <div className="muted">Lowest level reached.</div>}
    </Card>
  );
}

// ---- Settings ----

// ---- Audit ----

