export interface LeadStageSpec {
  key: string;
  label: string;
}

export const LEAD_STAGES: readonly LeadStageSpec[] = [
  { key: "new", label: "Fresh Lead" },
  { key: "contacted", label: "Contacted" },
  { key: "qualified", label: "Qualified Lead" },
  { key: "visit_booked", label: "Visit Booked" },
  { key: "visit_completed", label: "Visit Completed" },
  { key: "under_negotiation", label: "Under Negotiation" },
  { key: "cold", label: "Cold Leads" },
  { key: "booked", label: "Booked" },
  { key: "lost", label: "Lost" },
];

export const LEAD_STAGE_LABELS: Record<string, string> = Object.fromEntries(
  LEAD_STAGES.map((s) => [s.key, s.label]),
);

export const LEAD_PRIORITY_TONE: Record<string, "neutral" | "info" | "warning" | "danger"> = {
  low: "neutral",
  medium: "info",
  high: "warning",
  urgent: "danger",
};

export function formatLeadStage(stage: string): string {
  return LEAD_STAGE_LABELS[stage] ?? stage.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
