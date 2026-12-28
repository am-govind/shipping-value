import { P } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { TasksPanel, userName, useUsers } from "../components/TasksPanel";
import { AuthenticatedImage } from "../components/AuthenticatedImage";
import { VisitForm } from "../components/VisitsPanel";
import {
  Button,
  Card,
  DateText,
  Input,
  KV,
  Modal,
  PageHeader,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextArea,
  useAction,
  useToast,
} from "../components/ui";
import { api, openAuthenticatedFile } from "../lib/api";
import { Can, useCan } from "../lib/auth";

const VISIT_STATUSES = ["scheduled", "in_progress", "completed", "cancelled", "missed"] as const;

export function SiteVisitsPage() {
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newFor, setNewFor] = useState<string | null>(null);
  const props = useQuery({ queryKey: ["properties", "picker"], queryFn: () => api.properties.list({ limit: 500 }), enabled: newFor !== null });
  const visits = useQuery({
    queryKey: ["site-visits", "list", status, mine],
    queryFn: () => api.siteVisits.list({ status: status ? [status] : undefined, mine: mine || undefined, limit: 200 }),
  });

  const allVisits = visits.data?.items ?? [];
  const scheduledCount = allVisits.filter((v) => v.status === "scheduled").length;
  const completedCount = allVisits.filter((v) => v.status === "completed").length;
  const outcomesCount = allVisits.filter((v) => !!v.outcome).length;
  const [tileModal, setTileModal] = useState<"all" | "scheduled" | "completed" | "outcomes" | null>(null);

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Field operations & site visits"
        subtitle="Manage parcel ground inspections, GPS check-ins, boundary photography, and verification outcomes."
        actions={
          <Can p={P.SITE_VISIT_WRITE}>
            <Button variant="primary" onClick={() => setNewFor("")}>
              + Schedule visit
            </Button>
          </Can>
        }
      />

      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Total Inspections"
          value={allVisits.length}
          tone="neutral"
          hint="Logged site visits"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Scheduled Upcoming"
          value={scheduledCount}
          tone="info"
          hint="Pending ground visits"
          onClick={() => setTileModal("scheduled")}
        />
        <Stat
          label="Completed Visits"
          value={completedCount}
          tone="success"
          hint={`${allVisits.length > 0 ? Math.round((completedCount / allVisits.length) * 100) : 0}% execution rate`}
          onClick={() => setTileModal("completed")}
        />
        <Stat
          label="Outcomes Documented"
          value={outcomesCount}
          tone={outcomesCount > 0 ? "success" : "neutral"}
          hint="Site inspection reports on file"
          onClick={() => setTileModal("outcomes")}
        />
      </div>

      {/* 2. Site Visits Workspace */}
      <Card title={`Site visits (${allVisits.length})`}>
        <div className="stack" style={{ gap: "14px" }}>
          <div className="filter-toolbar">
            <div className="row" style={{ gap: "4px" }}>
              {(["all", "scheduled", "in_progress", "completed", "cancelled"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={(st === "all" ? !status : status === st) ? "primary" : "default"}
                  onClick={() => setStatus(st === "all" ? "" : st)}
                >
                  {st === "all" ? "All Visits" : st.charAt(0).toUpperCase() + st.slice(1).replace(/_/g, " ")}
                </Button>
              ))}
            </div>
            <label className="row small" style={{ marginLeft: "auto", cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              Assigned to me only
            </label>
          </div>

          <Table
            rows={allVisits}
            onRowClick={(v) => setOpenId(v.id)}
            empty="No site visits match the specified filter."
            columns={[
              {
                key: "t",
                header: "Inspection Title",
                render: (v) => <strong>{v.title}</strong>,
              },
              {
                key: "w",
                header: "Scheduled Window",
                render: (v) => <DateText value={v.scheduled_start} time />,
              },
              {
                key: "s",
                header: "Status",
                render: (v) => <StatusBadge status={v.status} />,
              },
              {
                key: "a",
                header: "Field Attendees",
                render: (v) => (
                  <span className="badge" style={{ background: "var(--muted-bg)", color: "var(--text)" }}>
                    {v.attendees.length} inspector(s)
                  </span>
                ),
              },
              {
                key: "o",
                header: "Inspection Summary",
                render: (v) => v.outcome ? <span>{v.outcome}</span> : <span className="muted">—</span>,
              },
            ]}
          />
        </div>
      </Card>
      {newFor === "" && (
        <Modal title="Choose property" onClose={() => setNewFor(null)}>
          <Select
            placeholder="Choose property…"
            value=""
            onChange={(e) => setNewFor(e.target.value)}
            options={(props.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
          />
        </Modal>
      )}
      {newFor && <VisitForm link={{ property_id: newFor }} onClose={() => setNewFor(null)} onCreated={setOpenId} />}
      {openId && <VisitDetailModal id={openId} onClose={() => setOpenId(null)} />}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All site visits"
              : tileModal === "scheduled"
                ? "Scheduled upcoming visits"
                : tileModal === "completed"
                  ? "Completed visits"
                  : "Visits with documented outcomes"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? allVisits
                  : tileModal === "scheduled"
                    ? allVisits.filter((v) => v.status === "scheduled")
                    : tileModal === "completed"
                      ? allVisits.filter((v) => v.status === "completed")
                      : allVisits.filter((v) => !!v.outcome)
              }
              empty="No matching site visits."
              columns={[
                { key: "title", header: "Visit", render: (v) => <strong>{v.title}</strong> },
                { key: "status", header: "Status", render: (v) => <StatusBadge status={v.status} /> },
                { key: "when", header: "Scheduled", render: (v) => <DateText value={v.scheduled_start} time /> },
                { key: "out", header: "Outcome", render: (v) => v.outcome ?? "—" },
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function currentPosition(): Promise<{ latitude: number; longitude: number; accuracy_m: number }> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy_m: p.coords.accuracy }),
      (e) => reject(new Error(`Location unavailable: ${e.message}`)),
      { enableHighAccuracy: true, timeout: 15_000 },
    ),
  );
}

export function VisitDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const allowed = useCan();
  const toast = useToast();
  const users = useUsers();
  const visit = useQuery({ queryKey: ["site-visits", "detail", id], queryFn: () => api.siteVisits.get(id) });
  const [note, setNote] = useState("");
  const [caption, setCaption] = useState("");
  const inv = [["site-visits"], ["control-center"]];
  const checkIn = useAction(async () => api.siteVisits.checkIn(id, { ...(await currentPosition()), recorded_at: new Date().toISOString() }), { invalidate: inv, success: "Checked in" });
  const checkOut = useAction(async () => {
    const outcome = window.prompt("Visit outcome") ?? undefined;
    return api.siteVisits.checkOut(id, { ...(await currentPosition()), recorded_at: new Date().toISOString(), outcome });
  }, { invalidate: inv, success: "Checked out" });
  const addNote = useAction(async () => {
    const pos = await currentPosition().catch(() => null);
    return api.siteVisits.addNote(id, { body: note, latitude: pos?.latitude, longitude: pos?.longitude, recorded_at: new Date().toISOString() });
  }, { invalidate: inv, onSuccess: () => setNote("") });
  const upload = useAction(async (file: File) => {
    const pos = await currentPosition().catch(() => null);
    const form = new FormData();
    form.append("file", file);
    if (caption) form.append("caption", caption);
    if (pos) {
      form.append("latitude", String(pos.latitude));
      form.append("longitude", String(pos.longitude));
    }
    form.append("captured_at", new Date(file.lastModified).toISOString());
    return api.siteVisits.uploadMedia(id, form);
  }, { invalidate: inv, onSuccess: () => setCaption("") });
  const cancel = useAction(() => api.siteVisits.update(id, { status: "cancelled" }), { invalidate: inv });

  const v = visit.data;
  if (!v) return null;
  const canWrite = allowed(P.SITE_VISIT_WRITE);
  return (
    <Modal title={v.title} onClose={onClose} wide>
      <div className="stack">
        {v.conflicts.length > 0 && (
          <div className="warn">Overlaps with: {v.conflicts.map((c) => `${c.title} (${new Date(c.scheduled_start).toLocaleString("en-IN")})`).join(", ")}</div>
        )}
        {canWrite && (
          <div className="row">
            {v.status === "scheduled" && <Button variant="primary" onClick={() => checkIn.mutate(undefined)}>Check in here</Button>}
            {v.status === "in_progress" && <Button variant="primary" onClick={() => checkOut.mutate(undefined)}>Check out</Button>}
            {v.status === "scheduled" && <Button variant="danger" onClick={() => cancel.mutate(undefined)}>Cancel visit</Button>}
          </div>
        )}
        <KV
          items={[
            ["Status", <StatusBadge status={v.status} />],
            ["Property", v.property_id ? <Link to={`/properties/${v.property_id}`} onClick={onClose}>Open property</Link> : "—"],
            ["Deal", v.deal_id ? <Link to={`/deals/${v.deal_id}`} onClick={onClose}>Open deal</Link> : "—"],
            ["Scheduled", <span><DateText value={v.scheduled_start} time /> {v.scheduled_end && <>– <DateText value={v.scheduled_end} time /></>}</span>],
            ["Purpose", v.purpose],
            ["Meeting point", v.meeting_point],
            ["Check-in", v.check_in_at ? `${new Date(v.check_in_at).toLocaleString("en-IN")} at ${v.check_in_lat?.toFixed(5)}, ${v.check_in_lng?.toFixed(5)} (±${Math.round(v.check_in_accuracy_m ?? 0)} m)` : "—"],
            ["Check-out", v.check_out_at ? `${new Date(v.check_out_at).toLocaleString("en-IN")} at ${v.check_out_lat?.toFixed(5)}, ${v.check_out_lng?.toFixed(5)}` : "—"],
            ["Outcome", v.outcome],
            ["Attendees", v.attendees.map((a) => (a.user_id ? userName(users.data, a.user_id) : a.name) + ` (${a.role})`).join(", ") || "—"],
          ]}
        />
        <Card title="Notes">
          <div className="stack">
            {v.notes.map((n) => (
              <div key={n.id}>
                <div className="muted small">{userName(users.data, n.author_id)} · <DateText value={n.recorded_at} time /></div>
                <div>{n.body}</div>
              </div>
            ))}
            {v.notes.length === 0 && <span className="muted">No notes yet.</span>}
            {canWrite && (
              <form className="stack" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(undefined); }}>
                <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a field note…" />
                <div className="row"><Button>Add note</Button></div>
              </form>
            )}
          </div>
        </Card>
        <Card title="Photos and media">
          <div className="row">
            {v.media.map((m) => (
              <button key={m.id} className="btn btn-sm" title={m.caption ?? m.filename} onClick={() => void openAuthenticatedFile(api.siteVisits.mediaUrl(v.id, m.id), m.filename)}>
                {m.kind === "photo" ? <AuthenticatedImage src={api.siteVisits.mediaUrl(v.id, m.id)} alt={m.caption ?? m.filename} style={{ width: 120, height: 90, objectFit: "cover", borderRadius: 6 }} /> : m.filename}
              </button>
            ))}
            {v.media.length === 0 && <span className="muted">No media.</span>}
          </div>
          {canWrite && (
            <div className="row" style={{ marginTop: 8 }}>
              <Input placeholder="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} style={{ width: 240 }} />
              <input
                type="file"
                accept="image/*,video/*,audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload.mutate(f);
                  else toast("error", "No file chosen");
                  e.target.value = "";
                }}
              />
            </div>
          )}
        </Card>
        <TasksPanel link={{ site_visit_id: v.id }} />
      </div>
    </Modal>
  );
}
