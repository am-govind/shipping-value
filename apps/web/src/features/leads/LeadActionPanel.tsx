import { LEAD_STAGES, type SalesLead } from "@landcrm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Field, Input, Modal, Select, TextArea } from "../../components/ui";
import { api } from "../../lib/api";

export function LeadActionPanel({
  lead,
  initialMode = "remark",
  onClose,
}: {
  lead: Pick<SalesLead, "id" | "name" | "phone" | "status">;
  initialMode?: "remark" | "call";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"remark" | "call">(initialMode);
  const [activityType, setActivityType] = useState("note");
  const [callStatus, setCallStatus] = useState<"dialed" | "answered" | "not_answered" | "missed">("answered");
  const [durationSec, setDurationSec] = useState("60");
  const [stage, setStage] = useState(lead.status);
  const [followUp, setFollowUp] = useState("");
  const [summary, setSummary] = useState("");

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["sales", "leads"] });
    void qc.invalidateQueries({ queryKey: ["sales", "lead", lead.id] });
    void qc.invalidateQueries({ queryKey: ["sales", "lead-activities", lead.id] });
    void qc.invalidateQueries({ queryKey: ["sales", "calls"] });
  };

  const remarkMut = useMutation({
    mutationFn: () =>
      api.sales.createLeadActivity(lead.id, {
        activity_type: activityType,
        summary: summary.trim(),
        status: stage !== lead.status ? stage : null,
        next_follow_up_at: followUp ? new Date(followUp).toISOString() : null,
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  const callMut = useMutation({
    mutationFn: () =>
      api.sales.createCall({
        lead_id: lead.id,
        lead_name: lead.name,
        phone: lead.phone || "—",
        direction: "outgoing",
        status: callStatus,
        duration_sec: Number(durationSec) || 0,
        before_stage: lead.status,
        after_stage: stage !== lead.status ? stage : null,
        notes: summary.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  return (
    <Modal title={`Update ${lead.name}`} onClose={onClose}>
      <div className="stack" style={{ gap: "12px" }}>
        <div className="row" style={{ gap: "8px", borderBottom: "1px solid var(--border)", paddingBottom: "8px" }}>
          <Button size="sm" variant={mode === "remark" ? "primary" : "ghost"} onClick={() => setMode("remark")}>
            Add Remark
          </Button>
          <Button size="sm" variant={mode === "call" ? "primary" : "ghost"} onClick={() => setMode("call")}>
            Log Call
          </Button>
        </div>

        {mode === "remark" ? (
          <Field label="Activity Type">
            <Select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
              options={["note", "call", "whatsapp", "meeting", "email", "share_brochure"]}
            />
          </Field>
        ) : (
          <div className="grid grid-2" style={{ gap: "10px" }}>
            <Field label="Call Status">
              <Select
                value={callStatus}
                onChange={(e) => setCallStatus(e.target.value as "dialed" | "answered" | "not_answered" | "missed")}
                options={["answered", "not_answered", "missed", "dialed"]}
              />
            </Field>
            <Field label="Duration (sec)">
              <Input type="number" min={0} value={durationSec} onChange={(e) => setDurationSec(e.target.value)} />
            </Field>
          </div>
        )}

        <Field label="Stage">
          <Select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            options={LEAD_STAGES.map((s) => ({ value: s.key, label: s.label }))}
          />
        </Field>

        {mode === "remark" && (
          <Field label="Next Follow-Up (optional)">
            <Input type="datetime-local" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </Field>
        )}

        <Field label={mode === "remark" ? "Remark / Summary" : "Call Notes"}>
          <TextArea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Spoke with buyer, shared brochure..."
          />
        </Field>

        <Button
          variant="primary"
          disabled={(mode === "remark" && !summary.trim()) || remarkMut.isPending || callMut.isPending}
          onClick={() => (mode === "remark" ? remarkMut.mutate() : callMut.mutate())}
        >
          {remarkMut.isPending || callMut.isPending ? "Saving..." : mode === "remark" ? "Save Remark" : "Save Call Log"}
        </Button>
      </div>
    </Modal>
  );
}
