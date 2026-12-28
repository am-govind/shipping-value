/**
 * MessagesPage — Creative, real-time organization chat for LandForge CRM.
 * Features:
 * - Online teammates quick-jump strip & All/Unread/Direct/Groups filters
 * - Seeded colorful avatars, date dividers, smart message grouping, and read-receipt ticks
 * - Animated typing bubble, quick emoji picker, and clickable Deal/Property record sharing
 * - Toggleable conversation info drawer
 */

import type { ChatRoom } from "@landcrm/domain";
import { formatMoneyCompact, humanize, P } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { Badge, Button, Empty, Input, LoadingState, Modal, PageHeader, StatusBadge } from "../components/ui";
import { AuthenticatedImage } from "../components/AuthenticatedImage";
import { api, openAuthenticatedFile } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useChatSocket } from "../lib/chatSocket";

const AVATAR_TONES = [
  { bg: "rgba(37, 99, 235, 0.14)", fg: "#2563eb" },
  { bg: "rgba(16, 185, 129, 0.14)", fg: "#059669" },
  { bg: "rgba(139, 92, 246, 0.14)", fg: "#7c3aed" },
  { bg: "rgba(245, 158, 11, 0.14)", fg: "#d97706" },
  { bg: "rgba(236, 72, 153, 0.14)", fg: "#db2777" },
  { bg: "rgba(6, 182, 212, 0.14)", fg: "#0891b2" },
];

const QUICK_EMOJIS = ["👍", "✅", "🎉", "📄", "🏠", "📍", "⏳", "🙏"];
const QUICK_REPLIES = [
  "Can we get a quick status update?",
  "Documents uploaded for review.",
  "Let's schedule a site visit.",
  "Approved — good to proceed!",
];

function avatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]!;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function roomTitle(room: ChatRoom, myId: string): string {
  if (room.name) return room.name;
  const other = room.members.find((m) => m.user_id !== myId) ?? room.members[0];
  return other?.display_name || other?.email || "Direct message";
}

function roomSubtitle(room: ChatRoom, myId: string): string {
  if (room.kind !== "direct") {
    const online = room.members.filter((m) => m.user_id !== myId && m.is_online).length;
    return `${room.members.length} members${online > 0 ? ` · ${online} online` : ""}`;
  }
  const other = room.members.find((m) => m.user_id !== myId);
  if (!other) return "Direct message";
  const roleTitle = other.title ? `${other.title} · ` : "";
  return `${roleTitle}${other.is_online ? "Active now" : "Offline"}`;
}

function isRoomOnline(room: ChatRoom, myId: string): boolean {
  return room.members.some((m) => m.user_id !== myId && m.is_online);
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDay) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function DealChatCard({ id, fallbackLabel }: { id: string; fallbackLabel: string }) {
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

function PropertyChatCard({ id, fallbackLabel }: { id: string; fallbackLabel: string }) {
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

function formatPreviewText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(\/deals\/[0-9a-fA-F-]+\)?/g, "💼 $1")
    .replace(/\[([^\]]+)\]\(\/properties\/[0-9a-fA-F-]+\)?/g, "🏞️ $1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Renders Deal/Property summary cards on top + message text below. */
function MessageBody({ text }: { text: string }) {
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

export function MessagesPage() {
  const me = useMe();
  const allowed = useCan();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { connected, typingByRoom, sendTyping } = useChatSocket();

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [roomFilter, setRoomFilter] = useState<"all" | "unread" | "direct" | "group">("all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [dmModalOpen, setDmModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [dirSearch, setDirSearch] = useState("");
  const [shareSearch, setShareSearch] = useState("");
  const [attachedRecord, setAttachedRecord] = useState<{ label: string; path: string; kind: "Deal" | "Property" } | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  const hashMatch = draft.match(/(?:^|\s)#([a-zA-Z0-9 _-]*)$/);
  const hashQuery = hashMatch ? hashMatch[1]!.trim().toLowerCase() : null;
  const mentionMatch = draft.match(/(?:^|\s)@([A-Za-z0-9._+-]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1]!.trim().toLowerCase() : null;

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | undefined>(undefined);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canWrite = allowed(P.CHAT_WRITE);

  const messagingEnabled = me.features?.messaging !== false;
  const roomsQuery = useQuery({
    queryKey: ["chat", "rooms"],
    queryFn: api.chat.rooms,
    enabled: !!me.tenant_id && !me.is_system_admin && messagingEnabled,
  });

  const directoryQuery = useQuery({
    queryKey: ["chat", "directory"],
    queryFn: api.chat.directory,
    enabled: !!me.tenant_id && !me.is_system_admin && messagingEnabled,
  });

  const shareDeals = useQuery({
    queryKey: ["deals", "chat-share"],
    queryFn: () => api.deals.list({ limit: 30 }),
    enabled: (shareOpen || hashQuery !== null) && allowed(P.DEAL_READ),
  });

  const shareProps = useQuery({
    queryKey: ["properties", "chat-share"],
    queryFn: () => api.properties.list({ limit: 30 }),
    enabled: (shareOpen || hashQuery !== null) && allowed(P.PROPERTY_READ),
  });

  const rooms = roomsQuery.data ?? [];
  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? rooms[0] ?? null,
    [rooms, selectedRoomId],
  );

  const messagesQuery = useQuery({
    queryKey: ["chat", "messages", activeRoom?.id],
    queryFn: () => api.chat.messages(activeRoom!.id),
    enabled: !!activeRoom?.id,
  });

  const markRead = useMutation({
    mutationFn: (roomId: string) => api.chat.markRead(roomId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
    },
  });

  useEffect(() => {
    if (activeRoom && activeRoom.unread_count > 0 && !markRead.isPending) {
      markRead.mutate(activeRoom.id);
    }
  }, [activeRoom?.id, activeRoom?.unread_count]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messagesQuery.data?.length, activeRoom?.id]);

  const sendMessage = useMutation({
    mutationFn: ({ roomId, body }: { roomId: string; body: string }) =>
      api.chat.sendMessage(roomId, body),
    onSuccess: (msg) => {
      qc.setQueryData(["chat", "messages", msg.room_id], (old: typeof messagesQuery.data) => {
        if (!old) return [msg];
        if (old.some((m) => m.id === msg.id)) return old;
        return [...old, msg];
      });
      void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
      setDraft("");
      setAttachedRecord(null);
      setAttachedFile(null);
      setEmojiOpen(false);
      if (activeRoom) sendTyping(activeRoom.id, false);
    },
  });

  const sendAttachment = useMutation({
    mutationFn: ({ roomId, file, body }: { roomId: string; file: File; body: string }) => {
      const form = new FormData();
      form.append("file", file);
      form.append("body", body);
      return api.chat.uploadAttachment(roomId, form);
    },
    onSuccess: (msg) => {
      qc.setQueryData(["chat", "messages", msg.room_id], (old: typeof messagesQuery.data) => {
        if (!old) return [msg];
        if (old.some((m) => m.id === msg.id)) return old;
        return [...old, msg];
      });
      void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
      setDraft("");
      setAttachedRecord(null);
      setAttachedFile(null);
      setEmojiOpen(false);
      if (activeRoom) sendTyping(activeRoom.id, false);
    },
  });

  const startDirect = useMutation({
    mutationFn: (userId: string) => api.chat.createDirect(userId),
    onSuccess: (room) => {
      qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) => {
        if (!old) return [room];
        if (old.some((r) => r.id === room.id)) return old;
        return [room, ...old];
      });
      void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
      setRoomFilter("all");
      setSelectedRoomId(room.id);
      setDmModalOpen(false);
      setDirSearch("");
    },
  });

  // Handle deep-link query params (?room=, ?dm=, ?attachType=, ?attachId=, ?attachLabel=)
  useEffect(() => {
    const roomParam = searchParams.get("room");
    const dmParam = searchParams.get("dm");
    const attachType = searchParams.get("attachType");
    const attachId = searchParams.get("attachId");
    const attachLabel = searchParams.get("attachLabel");

    if (!roomParam && !dmParam && !attachId) return;

    if (attachType === "deal" && attachId) {
      setAttachedRecord({
        kind: "Deal",
        path: `/deals/${attachId}`,
        label: attachLabel || "Linked Deal",
      });
    } else if (attachType === "property" && attachId) {
      setAttachedRecord({
        kind: "Property",
        path: `/properties/${attachId}`,
        label: attachLabel || "Linked Property",
      });
    }

    if (roomParam) {
      setRoomFilter("all");
      setSelectedRoomId(roomParam);
      setSearchParams({}, { replace: true });
    } else if (dmParam && !me.is_system_admin) {
      let cancelled = false;
      void api.chat.createDirect(dmParam).then((room) => {
        if (cancelled) return;
        qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) => {
          if (!old) return [room];
          if (old.some((r) => r.id === room.id)) return old;
          return [room, ...old];
        });
        void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
        setRoomFilter("all");
        setSelectedRoomId(room.id);
        setSearchParams({}, { replace: true });
      });
      return () => {
        cancelled = true;
      };
    } else {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, me.is_system_admin, qc, setSearchParams]);

  const createGroup = useMutation({
    mutationFn: () => api.chat.createGroup({ name: groupName.trim(), member_ids: groupMembers }),
    onSuccess: (room) => {
      qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) => {
        if (!old) return [room];
        if (old.some((r) => r.id === room.id)) return old;
        return [room, ...old];
      });
      void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
      setRoomFilter("all");
      setSelectedRoomId(room.id);
      setGroupModalOpen(false);
      setGroupName("");
      setGroupMembers([]);
      setDirSearch("");
    },
  });

  if (me.is_system_admin) {
    return (
      <section className="stack">
        <PageHeader title="Messages" subtitle="Organization chat is scoped to company members." />
        <Empty>System Administrators do not participate in tenant operational chat.</Empty>
      </section>
    );
  }

  const onlineTeammates = (directoryQuery.data ?? []).filter((u) => u.is_online);

  const filteredRooms = rooms.filter((r) => {
    if (roomFilter === "unread" && r.unread_count === 0) return false;
    if (roomFilter === "direct" && r.kind !== "direct") return false;
    if (roomFilter === "group" && r.kind === "direct") return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const title = roomTitle(r, me.id).toLowerCase();
    const membersText = r.members.map((m) => `${m.display_name ?? ""} ${m.email ?? ""}`).join(" ").toLowerCase();
    return title.includes(q) || membersText.includes(q);
  });

  const filteredDirectory = (directoryQuery.data ?? []).filter((u) => {
    const q = dirSearch.trim().toLowerCase();
    if (!q) return true;
    return `${u.display_name ?? ""} ${u.email ?? ""} ${u.title ?? ""} ${u.branch_name ?? ""}`.toLowerCase().includes(q);
  });

  const activeTyping = activeRoom ? typingByRoom[activeRoom.id] ?? [] : [];
  const otherMembersReadAt = activeRoom
    ? activeRoom.members
        .filter((m) => m.user_id !== me.id && m.last_read_at)
        .map((m) => new Date(m.last_read_at!).getTime())
    : [];
  const latestOtherRead = otherMembersReadAt.length > 0 ? Math.max(...otherMembersReadAt) : 0;

  function handleDraftChange(val: string) {
    setDraft(val);
    if (!activeRoom) return;
    sendTyping(activeRoom.id, val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      if (activeRoom) sendTyping(activeRoom.id, false);
    }, 2500);
  }

  function handleSend(overrideText?: string) {
    const baseText = (overrideText ?? draft).trim();
    const recordPrefix = !overrideText && attachedRecord ? `[${attachedRecord.label}](${attachedRecord.path})` : "";
    const text = [recordPrefix, baseText].filter(Boolean).join("\n");
    if (!activeRoom || !canWrite || sendMessage.isPending || sendAttachment.isPending) return;
    if (!overrideText && attachedFile) {
      sendAttachment.mutate({ roomId: activeRoom.id, file: attachedFile, body: text });
      return;
    }
    if (!text) return;
    sendMessage.mutate({ roomId: activeRoom.id, body: text });
  }

  function insertIntoDraft(snippet: string) {
    setDraft((prev) => (prev ? `${prev} ${snippet}` : snippet));
    setEmojiOpen(false);
    setShareOpen(false);
    composerRef.current?.focus();
  }

  const msgList = messagesQuery.data ?? [];

  if (!messagingEnabled) {
    return (
      <section className="stack">
        <PageHeader title="Messages" subtitle="Team messaging is disabled for this organization." />
        <Empty>
          Messaging is currently disabled for your organization. Contact your System Administrator to enable it.
        </Empty>
      </section>
    );
  }

  return (
    <section className="stack" style={{ gap: 14 }}>
      <PageHeader
        title={
          <span className="row" style={{ gap: 10, alignItems: "center" }}>
            <span>Messages</span>
            <span className={`chat-live-pill${connected ? " live" : ""}`}>
              <span className="chat-live-dot" />
              {connected ? "Live" : "Connecting…"}
            </span>
          </span>
        }
        subtitle="Real-time direct messages, group channels, and deal/property quick sharing across your team."
        actions={
          canWrite && (
            <div className="row" style={{ gap: 8 }}>
              <Button onClick={() => setGroupModalOpen(true)}>+ Group channel</Button>
              <Button variant="primary" onClick={() => setDmModalOpen(true)}>+ New chat</Button>
            </div>
          )
        }
      />

      <div className={`chat-shell${infoOpen && activeRoom ? " with-info" : ""}`}>
        {/* Left pane: online strip + filters + conversations */}
        <aside className="chat-sidebar">
          {onlineTeammates.length > 0 && (
            <div className="chat-online-strip">
              <div className="chat-strip-label">Online now ({onlineTeammates.length})</div>
              <div className="chat-strip-avatars">
                {onlineTeammates.map((u) => {
                  const name = u.display_name || u.email || "User";
                  const tone = avatarTone(name);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className="chat-strip-btn"
                      title={`Chat with ${name}`}
                      onClick={() => startDirect.mutate(u.id)}
                    >
                      <span className="chat-room-avatar sm" style={{ background: tone.bg, color: tone.fg }}>
                        {initials(name)}
                        <span className="chat-online-dot" />
                      </span>
                      <span className="chat-strip-name">{name.split(" ")[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="chat-sidebar-search">
            <Input
              placeholder="Search conversations…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="chat-filter-pills">
              {(["all", "unread", "direct", "group"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`chat-filter-pill${roomFilter === f ? " active" : ""}`}
                  onClick={() => setRoomFilter(f)}
                >
                  {f === "all" ? "All" : f === "unread" ? "Unread" : f === "direct" ? "Direct" : "Groups"}
                </button>
              ))}
            </div>
          </div>

          <div className="chat-room-list">
            {roomsQuery.isLoading ? (
              <LoadingState label="Loading conversations…" />
            ) : filteredRooms.length === 0 ? (
              <div className="empty" style={{ margin: 12 }}>
                No matching conversations. Click <strong>+ New chat</strong> to start one.
              </div>
            ) : (
              filteredRooms.map((r) => {
                const isSelected = activeRoom?.id === r.id;
                const online = isRoomOnline(r, me.id);
                const title = roomTitle(r, me.id);
                const tone = avatarTone(title);
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`chat-room-item${isSelected ? " active" : ""}`}
                    onClick={() => setSelectedRoomId(r.id)}
                  >
                    <div className="chat-room-avatar" style={{ background: tone.bg, color: tone.fg }}>
                      <span>{initials(title)}</span>
                      {online && <span className="chat-online-dot" title="Online" />}
                    </div>
                    <div className="chat-room-meta">
                      <div className="chat-room-top">
                        <strong className="chat-room-name">{title}</strong>
                        {r.last_message_at && (
                          <span className="chat-room-time">{formatTime(r.last_message_at)}</span>
                        )}
                      </div>
                      <div className="chat-room-bottom">
                        <span className="chat-room-preview">
                          {r.last_message_text ? formatPreviewText(r.last_message_text) : (r.kind === "direct" ? "Start chatting" : "Group created")}
                        </span>
                        {r.unread_count > 0 && (
                          <span className="chat-unread-pill">{r.unread_count}</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center pane: active thread */}
        <div className="chat-main">
          {!activeRoom ? (
            <div className="chat-empty-state">
              <div className="stack" style={{ alignItems: "center", gap: 12, maxWidth: 340 }}>
                <div className="chat-empty-icon">💬</div>
                <strong style={{ fontSize: 16 }}>Your organization workspace chat</strong>
                <span className="muted small">
                  Start a 1:1 conversation or group channel to coordinate deals, site visits, and approvals in real time.
                </span>
                {canWrite && (
                  <Button variant="primary" onClick={() => setDmModalOpen(true)}>
                    + Start conversation
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="chat-thread-header">
                <div className="row" style={{ gap: 10, alignItems: "center" }}>
                  {(() => {
                    const title = roomTitle(activeRoom, me.id);
                    const tone = avatarTone(title);
                    const online = isRoomOnline(activeRoom, me.id);
                    return (
                      <div className="chat-room-avatar" style={{ background: tone.bg, color: tone.fg }}>
                        <span>{initials(title)}</span>
                        {online && <span className="chat-online-dot" />}
                      </div>
                    );
                  })()}
                  <div>
                    <strong style={{ fontSize: 15 }}>{roomTitle(activeRoom, me.id)}</strong>
                    <div className="muted small">{roomSubtitle(activeRoom, me.id)}</div>
                  </div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <Badge tone={activeRoom.kind === "direct" ? "neutral" : "info"}>
                    {activeRoom.kind === "direct" ? "Direct" : "Group"}
                  </Badge>
                  <Button
                    size="sm"
                    variant={infoOpen ? "primary" : "default"}
                    onClick={() => setInfoOpen((v) => !v)}
                    title="Conversation details"
                  >
                    Info
                  </Button>
                </div>
              </div>

              <div className="chat-messages">
                {messagesQuery.isLoading ? (
                  <LoadingState label="Loading messages…" />
                ) : msgList.length === 0 ? (
                  <div className="chat-starter">
                    <div className="muted small">No messages yet. Tap a quick opener or type below:</div>
                    {canWrite && (
                      <div className="chat-quick-replies">
                        {QUICK_REPLIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="chat-quick-chip"
                            onClick={() => handleSend(q)}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  msgList.map((m, idx) => {
                    const isMine = m.sender_id === me.id;
                    const prev = idx > 0 ? msgList[idx - 1] : null;
                    const next = idx < msgList.length - 1 ? msgList[idx + 1] : null;
                    const showDay = !prev || formatDayLabel(prev.created_at) !== formatDayLabel(m.created_at);
                    const sameSenderPrev =
                      !showDay &&
                      prev?.sender_id === m.sender_id &&
                      new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 180_000;
                    const sameSenderNext =
                      next &&
                      formatDayLabel(next.created_at) === formatDayLabel(m.created_at) &&
                      next.sender_id === m.sender_id &&
                      new Date(next.created_at).getTime() - new Date(m.created_at).getTime() < 180_000;
                    const seen = isMine && latestOtherRead >= new Date(m.created_at).getTime();

                    return (
                      <div key={m.id} className="chat-msg-group">
                        {showDay && (
                          <div className="chat-day-divider">
                            <span>{formatDayLabel(m.created_at)}</span>
                          </div>
                        )}
                        {m.message_kind === "activity" ? (
                          <div className="chat-day-divider" style={{ margin: "6px 0" }}>
                            <span style={{ background: "#eef2ff", color: "#1e3a8a", border: "1px solid #c7d2fe", borderRadius: 999, padding: "4px 12px", fontSize: 12 }}>
                              {m.body} · {formatTime(m.created_at)}
                            </span>
                          </div>
                        ) : (
                          <div
                            className={`chat-msg${isMine ? " mine" : ""}${sameSenderPrev ? " cont-top" : ""}${sameSenderNext ? " cont-bottom" : ""}`}
                          >
                            {!isMine && !sameSenderPrev && (
                              <div className="chat-msg-sender">
                                {m.sender_name || m.sender_email || "Teammate"}
                              </div>
                            )}
                            <div className="chat-msg-bubble">
                              <MessageBody text={m.body} />
                              {m.attachments && m.attachments.length > 0 && (
                                <div className="stack" style={{ gap: 6, marginTop: 6 }}>
                                  {m.attachments.map((att) => {
                                    const url = api.chat.attachmentUrl(att.id);
                                    const isImg = att.content_type.startsWith("image/");
                                    return isImg ? (
                                      <button key={att.id} className="btn btn-sm" onClick={() => void openAuthenticatedFile(url, att.filename)}>
                                        <AuthenticatedImage src={url} alt={att.filename} style={{ maxWidth: 260, maxHeight: 200, borderRadius: 8, display: "block", objectFit: "cover" }} />
                                      </button>
                                    ) : (
                                      <button
                                        key={att.id}
                                        onClick={() => void openAuthenticatedFile(url, att.filename)}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 6,
                                          padding: "6px 10px",
                                          borderRadius: 8,
                                          background: isMine ? "rgba(255,255,255,0.16)" : "var(--muted-bg)",
                                          color: "inherit",
                                          fontSize: 12,
                                          textDecoration: "none",
                                        }}
                                      >
                                        <span>📄</span>
                                        <span>{att.filename}</span>
                                        <span className="muted" style={{ opacity: 0.8 }}>
                                          ({Math.max(1, Math.round(att.size_bytes / 1024))} KB)
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              <span className="chat-msg-meta-row">
                                <span className="chat-msg-time">{formatTime(m.created_at)}</span>
                                {isMine && (
                                  <span className={`chat-ticks${seen ? " seen" : ""}`} title={seen ? "Seen" : "Sent"}>
                                    {seen ? "✓✓" : "✓"}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {activeTyping.length > 0 && (
                  <div className="chat-msg">
                    <div className="chat-msg-sender">
                      {activeTyping.map((t) => t.userName).join(", ")}
                    </div>
                    <div className="chat-typing-bubble" aria-label="Typing">
                      <span /><span /><span />
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {canWrite && (
                <div className="chat-composer-wrap">
                  {mentionQuery !== null && (() => {
                    const userMatches = (directoryQuery.data ?? [])
                      .filter((u) => {
                        if (u.id === me.id) return false;
                        if (!mentionQuery) return true;
                        return `${u.display_name ?? ""} ${u.email ?? ""}`.toLowerCase().includes(mentionQuery);
                      })
                      .slice(0, 5);
                    if (userMatches.length === 0) return null;
                    return (
                      <div className="chat-hash-popover">
                        <div className="chat-hash-header">Mention teammate</div>
                        {userMatches.map((u) => {
                          const handle = u.email ? u.email.split("@")[0] : (u.display_name ?? "user").toLowerCase().replace(/\s+/g, ".");
                          return (
                            <button
                              key={u.id}
                              type="button"
                              className="chat-hash-item"
                              onClick={() => {
                                setDraft((prev) => prev.replace(/@[A-Za-z0-9._+-]*$/, `@${handle} `));
                                composerRef.current?.focus();
                              }}
                            >
                              <span className="chat-hash-badge">@</span>
                              <span>{u.display_name || u.email}</span>
                              {u.email && <span className="muted small">{u.email}</span>}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {hashQuery !== null && (() => {
                    const dealMatches = (shareDeals.data?.items ?? [])
                      .filter((d) => !hashQuery || `${d.code} ${d.title}`.toLowerCase().includes(hashQuery))
                      .slice(0, 4);
                    const propMatches = (shareProps.data?.items ?? [])
                      .filter((p) => !hashQuery || `${p.code} ${p.name}`.toLowerCase().includes(hashQuery))
                      .slice(0, 4);
                    if (dealMatches.length === 0 && propMatches.length === 0) return null;
                    return (
                      <div className="chat-mention-menu">
                        <div className="chat-mention-head">Link a Deal or Property</div>
                        {dealMatches.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            className="chat-mention-item"
                            onClick={() => {
                              setDraft((prev) => prev.replace(/(?:^|\s)#[a-zA-Z0-9 _-]*$/, "").trim());
                              setAttachedRecord({ label: `${d.code} · ${d.title}`, path: `/deals/${d.id}`, kind: "Deal" });
                              composerRef.current?.focus();
                            }}
                          >
                            <span><strong>{d.title}</strong> <span className="muted small mono">{d.code}</span></span>
                            <Badge tone="info">Deal</Badge>
                          </button>
                        ))}
                        {propMatches.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className="chat-mention-item"
                            onClick={() => {
                              setDraft((prev) => prev.replace(/(?:^|\s)#[a-zA-Z0-9 _-]*$/, "").trim());
                              setAttachedRecord({ label: `${p.code} · ${p.name}`, path: `/properties/${p.id}`, kind: "Property" });
                              composerRef.current?.focus();
                            }}
                          >
                            <span><strong>{p.name}</strong> <span className="muted small mono">{p.code}</span></span>
                            <Badge tone="neutral">Property</Badge>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                  {emojiOpen && (
                    <div className="chat-emoji-bar">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          className="chat-emoji-btn"
                          onClick={() => insertIntoDraft(em)}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                  {attachedRecord && (
                    <div className="chat-attach-bar">
                      <span className="chat-attach-pill">
                        <span>{attachedRecord.kind === "Deal" ? "💼" : "🏞️"}</span>
                        <strong>{attachedRecord.label}</strong>
                        <button
                          type="button"
                          className="chat-attach-remove"
                          onClick={() => setAttachedRecord(null)}
                          aria-label="Remove attached record"
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                  )}
                  {attachedFile && (
                    <div className="chat-attached-bar">
                      <span className="chat-attach-chip">
                        <span className="chat-attach-kind">{attachedFile.type.startsWith("image/") ? "Photo" : "PDF"}</span>
                        <span>{attachedFile.name} ({Math.max(1, Math.round(attachedFile.size / 1024))} KB)</span>
                        <button
                          type="button"
                          className="chat-attach-remove"
                          onClick={() => setAttachedFile(null)}
                          aria-label="Remove attached file"
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                  )}
                  <div className="chat-composer">
                    <input
                      ref={fileInputRef}
                      type="file"
                      hidden
                      accept="image/*,.pdf"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setAttachedFile(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="chat-tool-btn"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach site photo or PDF"
                      aria-label="Attach site photo or PDF"
                    >
                      📎
                    </button>
                    <button
                      type="button"
                      className="chat-tool-btn"
                      onClick={() => setEmojiOpen((v) => !v)}
                      title="Insert emoji"
                      aria-label="Insert emoji"
                    >
                      😊
                    </button>
                    {(allowed(P.DEAL_READ) || allowed(P.PROPERTY_READ)) && (
                      <button
                        type="button"
                        className="chat-tool-btn"
                        onClick={() => setShareOpen(true)}
                        title="Link a Deal or Property"
                        aria-label="Link a Deal or Property"
                      >
                        🔗
                      </button>
                    )}
                    <textarea
                      ref={composerRef}
                      className="chat-textarea"
                      rows={1}
                      placeholder={`Message ${roomTitle(activeRoom, me.id)}… (Enter to send)`}
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                    />
                    <Button
                      variant="primary"
                      disabled={(!draft.trim() && !attachedRecord && !attachedFile) || sendMessage.isPending || sendAttachment.isPending}
                      onClick={() => handleSend()}
                    >
                      {sendAttachment.isPending ? "Uploading…" : "Send"}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Optional right info drawer */}
        {infoOpen && activeRoom && (
          <aside className="chat-info-drawer">
            <div className="chat-info-header">
              <strong>Conversation info</strong>
              <button type="button" className="btn btn-sm" onClick={() => setInfoOpen(false)}>✕</button>
            </div>
            <div className="chat-info-body">
              <div className="stack" style={{ gap: 4 }}>
                <span className="muted small">MEMBERS ({activeRoom.members.length})</span>
                {activeRoom.members.map((m) => {
                  const name = m.display_name || m.email || "Member";
                  const tone = avatarTone(name);
                  return (
                    <div key={m.user_id} className="chat-info-member">
                      <span className="chat-room-avatar sm" style={{ background: tone.bg, color: tone.fg }}>
                        {initials(name)}
                        {m.is_online && <span className="chat-online-dot" />}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong className="small" style={{ display: "block" }}>
                          {name}{m.user_id === me.id ? " (You)" : ""}
                        </strong>
                        <span className="muted small">{m.title || m.email || "Team member"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Share Deal or Property Modal */}
      {shareOpen && (
        <Modal title="Link a Deal or Property" onClose={() => setShareOpen(false)}>
          <div className="stack" style={{ gap: 12 }}>
            <Input
              autoFocus
              placeholder="Search deals or properties…"
              value={shareSearch}
              onChange={(e) => setShareSearch(e.target.value)}
            />
            <div className="chat-dir-list">
              {(shareDeals.data?.items ?? [])
                .filter((d) => `${d.code} ${d.title}`.toLowerCase().includes(shareSearch.trim().toLowerCase()))
                .slice(0, 8)
                .map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className="chat-dir-row"
                    onClick={() => {
                      setAttachedRecord({ label: `${d.code} · ${d.title}`, path: `/deals/${d.id}`, kind: "Deal" });
                      setShareOpen(false);
                      composerRef.current?.focus();
                    }}
                  >
                    <div>
                      <strong>{d.title}</strong>
                      <div className="muted small mono">{d.code} · Deal</div>
                    </div>
                    <span className="small" style={{ color: "var(--primary)", fontWeight: 600 }}>Attach →</span>
                  </button>
                ))}
              {(shareProps.data?.items ?? [])
                .filter((p) => `${p.code} ${p.name}`.toLowerCase().includes(shareSearch.trim().toLowerCase()))
                .slice(0, 8)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="chat-dir-row"
                    onClick={() => {
                      setAttachedRecord({ label: `${p.code} · ${p.name}`, path: `/properties/${p.id}`, kind: "Property" });
                      setShareOpen(false);
                      composerRef.current?.focus();
                    }}
                  >
                    <div>
                      <strong>{p.name}</strong>
                      <div className="muted small mono">{p.code} · Property</div>
                    </div>
                    <span className="small" style={{ color: "var(--primary)", fontWeight: 600 }}>Attach →</span>
                  </button>
                ))}
            </div>
          </div>
        </Modal>
      )}

      {/* Start 1:1 Direct Message Modal */}
      {dmModalOpen && (
        <Modal title="New direct message" onClose={() => setDmModalOpen(false)}>
          <div className="stack" style={{ gap: 12 }}>
            <Input
              autoFocus
              placeholder="Search teammates by name, email, or branch…"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
            />
            {directoryQuery.isLoading ? (
              <LoadingState label="Loading directory…" />
            ) : filteredDirectory.length === 0 ? (
              <Empty>No matching teammates found.</Empty>
            ) : (
              <div className="chat-dir-list">
                {filteredDirectory.map((u) => {
                  const name = u.display_name || u.email || "Member";
                  const tone = avatarTone(name);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className="chat-dir-row"
                      disabled={startDirect.isPending}
                      onClick={() => startDirect.mutate(u.id)}
                    >
                      <div className="chat-dir-left">
                        <span className="chat-room-avatar sm" style={{ background: tone.bg, color: tone.fg }}>
                          {initials(name)}
                          {u.is_online && <span className="chat-online-dot" />}
                        </span>
                        <div>
                          <strong>{name}</strong>
                          <div className="muted small">
                            {[u.role_names.join(", "), u.branch_name].filter(Boolean).join(" · ") || u.email}
                          </div>
                        </div>
                      </div>
                      <span className="small" style={{ color: "var(--primary)", fontWeight: 600 }}>Message →</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Create Group Channel Modal */}
      {groupModalOpen && (
        <Modal title="Create group channel" onClose={() => setGroupModalOpen(false)}>
          <form
            className="stack"
            style={{ gap: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (groupName.trim().length >= 2 && groupMembers.length > 0) {
                createGroup.mutate();
              }
            }}
          >
            <Input
              required
              minLength={2}
              placeholder="Channel name (e.g. Bhopal Acquisition Team)"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
            <Input
              placeholder="Filter teammates…"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
            />
            <div className="chat-dir-list" style={{ maxHeight: 240 }}>
              {directoryQuery.isLoading ? (
                <LoadingState label="Loading teammates…" />
              ) : (
                filteredDirectory.map((u) => {
                  const checked = groupMembers.includes(u.id);
                  return (
                    <label key={u.id} className="chat-dir-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setGroupMembers((prev) =>
                            checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                          )
                        }
                      />
                      <div>
                        <strong>{u.display_name || u.email}</strong>
                        <div className="muted small">
                          {[u.role_names.join(", "), u.branch_name].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" onClick={() => setGroupModalOpen(false)}>Cancel</Button>
              <Button
                type="submit"
                variant="primary"
                disabled={groupName.trim().length < 2 || groupMembers.length === 0 || createGroup.isPending}
              >
                {createGroup.isPending ? "Creating…" : `Create (${groupMembers.length} selected)`}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
