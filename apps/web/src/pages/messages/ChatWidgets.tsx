import type { ChatRoom } from "@landcrm/domain";
import { formatMoneyCompact, humanize, P } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { StatusBadge } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan } from "../../lib/auth";

const AVATAR_TONES = [
  { bg: "rgba(37, 99, 235, 0.14)", fg: "#2563eb" },
  { bg: "rgba(16, 185, 129, 0.14)", fg: "#059669" },
  { bg: "rgba(139, 92, 246, 0.14)", fg: "#7c3aed" },
  { bg: "rgba(245, 158, 11, 0.14)", fg: "#d97706" },
  { bg: "rgba(236, 72, 153, 0.14)", fg: "#db2777" },
  { bg: "rgba(6, 182, 212, 0.14)", fg: "#0891b2" },
];


export function avatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function roomTitle(room: ChatRoom, myId: string): string {
  if (room.name) return room.name;
  const other = room.members.find((m) => m.user_id !== myId) ?? room.members[0];
  return other?.display_name || other?.email || "Direct message";
}

export function roomSubtitle(room: ChatRoom, myId: string): string {
  if (room.kind !== "direct") {
    const online = room.members.filter((m) => m.user_id !== myId && m.is_online).length;
    return `${room.members.length} members${online > 0 ? ` · ${online} online` : ""}`;
  }
  const other = room.members.find((m) => m.user_id !== myId);
  if (!other) return "Direct message";
  const roleTitle = other.title ? `${other.title} · ` : "";
  return `${roleTitle}${other.is_online ? "Active now" : "Offline"}`;
}

export function isRoomOnline(room: ChatRoom, myId: string): boolean {
  return room.members.some((m) => m.user_id !== myId && m.is_online);
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDay) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

export function DealChatCard({ id, fallbackLabel }: { id: string; fallbackLabel: string }) {
  const allowed = useCan();
  const dealQuery = useQuery({
    queryKey: ["deals", "chat-card", id],
    queryFn: () => api.deals.get(id),
    enabled: allowed(P.DEAL_READ),
    staleTime: 60_000,
    retry: false,
  });
  const d = dealQuery.data;
  const price = d ? (d.negotiated_price ?? d.expected_price ?? d.asking_price) : null;

  return (
    <Link to={`/deals/${id}`} className="chat-record-card">
      <div className="chat-record-card-top">
        <span className="chat-record-type">DEAL {d ? `· ${d.code}` : ""}</span>
        {d && (
          <span className="row" style={{ gap: 4 }}>
            <StatusBadge status={d.status} />
            <StatusBadge status={d.priority} />
          </span>
        )}
      </div>
      <div className="chat-record-card-title">{d?.title ?? fallbackLabel}</div>
      {d && (
        <div className="chat-record-card-meta">
          {price && <span>{formatMoneyCompact(price, d.currency)}</span>}
          {price && d.next_action && <span>·</span>}
          {d.next_action && <span className="chat-record-next">Next: {d.next_action}</span>}
        </div>
      )}
      <div className="chat-record-card-link">Open deal →</div>
    </Link>
  );
}

export function PropertyChatCard({ id, fallbackLabel }: { id: string; fallbackLabel: string }) {
  const allowed = useCan();
  const propQuery = useQuery({
    queryKey: ["properties", "chat-card", id],
    queryFn: () => api.properties.get(id),
    enabled: allowed(P.PROPERTY_READ),
    staleTime: 60_000,
    retry: false,
  });
  const p = propQuery.data;

  return (
    <Link to={`/properties/${id}`} className="chat-record-card">
      <div className="chat-record-card-top">
        <span className="chat-record-type">PROPERTY {p ? `· ${p.code}` : ""}</span>
        {p && <StatusBadge status={p.title_status} />}
      </div>
      <div className="chat-record-card-title">{p?.name ?? fallbackLabel}</div>
      {p && (
        <div className="chat-record-card-meta">
          <span>{humanize(p.land_type)}</span>
          {p.area_value && (
            <>
              <span>·</span>
              <span>{p.area_value} {p.area_unit ?? ""}</span>
            </>
          )}
          <span>·</span>
          <span>{humanize(p.status)}</span>
        </div>
      )}
      <div className="chat-record-card-link">Open property →</div>
    </Link>
  );
}

export function formatPreviewText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(\/deals\/[0-9a-fA-F-]+\)?/g, "💼 $1")
    .replace(/\[([^\]]+)\]\(\/properties\/[0-9a-fA-F-]+\)?/g, "🏞️ $1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Renders Deal/Property summary cards on top + message text below. */
export function MessageBody({ text }: { text: string }) {
  const regex = /\[([^\]]+)\]\(\/(deals|properties)\/([0-9a-fA-F-]+)\)?/g;
  const records: { kind: "deals" | "properties"; id: string; label: string }[] = [];
  const cleanText = text
    .replace(regex, (_, label: string, kind: "deals" | "properties", id: string) => {
      records.push({ kind, id, label });
      return "";
    })
    .trim();

  return (
    <div className="chat-msg-content">
      {records.map((rec, idx) =>
        rec.kind === "deals" ? (
          <DealChatCard key={`${rec.id}-${idx}`} id={rec.id} fallbackLabel={rec.label} />
        ) : (
          <PropertyChatCard key={`${rec.id}-${idx}`} id={rec.id} fallbackLabel={rec.label} />
        ),
      )}
      {cleanText && <span>{cleanText}</span>}
    </div>
  );
}

