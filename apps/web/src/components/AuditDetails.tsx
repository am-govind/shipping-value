import { humanize } from "@landcrm/domain";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): boolean {
  return typeof v === "string" && UUID_RE.test(v.trim());
}

function formatVal(
  key: string,
  val: unknown,
  lookups?: { branches?: Record<string, string>; users?: Record<string, string> },
): string {
  if (val === null || val === undefined || val === "") return "None";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (Array.isArray(val)) {
    const nonUuid = val.filter((x) => !isUuid(x));
    if (nonUuid.length === 0) return `${val.length} item(s)`;
    return nonUuid.map((x) => formatVal(key, x, lookups)).join(", ");
  }
  if (typeof val === "string") {
    if (key === "branch_id" && lookups?.branches?.[val]) return lookups.branches[val]!;
    if ((key.endsWith("user_id") || key === "assignee_id" || key === "actor_id") && lookups?.users?.[val]) {
      return lookups.users[val]!;
    }
    if (isUuid(val)) return "Updated";
    if (val.includes("_") && !val.includes(" ")) return humanize(val);
    return val;
  }
  if (typeof val === "number") return String(val);
  return "Updated";
}

export function AuditDetails({
  changes,
  metadata,
  branches,
  users,
}: {
  changes?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  branches?: Record<string, string>;
  users?: Record<string, string>;
}) {
  const merged = { ...(changes ?? {}), ...(metadata ?? {}) };
  const lookups = { branches, users };
  const entries: { label: string; text: string }[] = [];

  for (const [rawKey, rawVal] of Object.entries(merged)) {
    if (rawVal === null || rawVal === undefined) continue;
    // Hide pure internal ID references like snapshot_id, template_version_id, etc.
    if (rawKey.endsWith("_id") && isUuid(rawVal)) {
      const resolved = formatVal(rawKey, rawVal, lookups);
      if (resolved === "Updated") continue;
      const label = humanize(rawKey.replace(/_id$/, ""));
      entries.push({ label, text: resolved });
      continue;
    }
    if (rawKey.endsWith("_ids") && Array.isArray(rawVal)) {
      if (rawVal.length === 0) continue;
      const label = humanize(rawKey.replace(/_ids$/, ""));
      entries.push({ label, text: `${rawVal.length} item(s)` });
      continue;
    }

    const label = humanize(rawKey.replace(/_id$/, ""));
    if (rawVal && typeof rawVal === "object" && !Array.isArray(rawVal) && ("from" in rawVal || "to" in rawVal)) {
      const diff = rawVal as { from?: unknown; to?: unknown };
      const fromText = formatVal(rawKey, diff.from, lookups);
      const toText = formatVal(rawKey, diff.to, lookups);
      if (fromText === "None" && toText !== "None") {
        entries.push({ label, text: toText });
      } else {
        entries.push({ label, text: `${fromText} → ${toText}` });
      }
      continue;
    }

    if (typeof rawVal === "object" && !Array.isArray(rawVal)) continue;
    entries.push({ label, text: formatVal(rawKey, rawVal, lookups) });
  }

  if (entries.length === 0) return <span className="muted">—</span>;

  return (
    <div className="row" style={{ gap: 6 }}>
      {entries.map((item, idx) => (
        <span key={idx} className="badge" style={{ background: "var(--muted-bg)", color: "var(--text-secondary)", fontWeight: 500 }}>
          <strong style={{ fontWeight: 600 }}>{item.label}:</strong> {item.text}
        </span>
      ))}
    </div>
  );
}
