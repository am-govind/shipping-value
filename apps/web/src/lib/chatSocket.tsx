/**
 * ChatProvider — maintains a single live WebSocket connection for the active tenant user,
 * syncs React Query caches on incoming messages/presence/read-acks, and tracks typing state.
 */

import type { ChatDirectoryUser, ChatMessage, ChatRoom, ChatWsEvent } from "@landcrm/domain";
import { P } from "@landcrm/domain";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { api } from "./api";
import { useCan, useMe } from "./auth";
import { useToast } from "../components/ui";

interface TypingEntry {
  userId: string;
  userName: string;
  expiresAt: number;
}

interface ChatContextValue {
  connected: boolean;
  typingByRoom: Record<string, TypingEntry[]>;
  sendTyping: (roomId: string, isTyping: boolean) => void;
}

const ChatContext = createContext<ChatContextValue>({
  connected: false,
  typingByRoom: {},
  sendTyping: () => {},
});

export function appendChatMessage(qc: QueryClient, msg: ChatMessage, replaceId?: string) {
  qc.setQueryData<ChatMessage[]>(["chat", "messages", msg.room_id], (old) => {
    const base = replaceId ? (old ?? []).filter((m) => m.id !== replaceId) : old ?? [];
    if (base.some((m) => m.id === msg.id)) return base;
    return [...base, msg];
  });
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const allowed = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [connected, setConnected] = useState(false);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, TypingEntry[]>>({});
  const wsRef = useRef<WebSocket | null>(null);

  const enabled = !!me.tenant_id && !me.is_system_admin && allowed(P.CHAT_READ);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | undefined;
    let attempt = 0;

    async function connect() {
      if (cancelled) return;
      try {
        const { ticket } = await api.chat.wsTicket();
        if (cancelled) return;
        const ws = new WebSocket(api.chat.wsUrl(ticket));
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          setConnected(true);
        };

        ws.onmessage = (ev) => {
          let event: ChatWsEvent;
          try {
            event = JSON.parse(ev.data as string) as ChatWsEvent;
          } catch {
            return;
          }

          if (event.type === "message.new") {
            appendChatMessage(qc, event.message);
            let foundRoom = false;
            qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) => {
              if (!old) return old;
              const idx = old.findIndex((r) => r.id === event.room_id);
              if (idx === -1) return old;
              foundRoom = true;
              const target = old[idx]!;
              const preview =
                event.message.body.trim() ||
                (event.message.attachments?.length ? `Attachment: ${event.message.attachments[0]!.filename}` : "");
              const updated: ChatRoom = {
                ...target,
                last_message_text: preview,
                last_message_at: event.message.created_at,
                last_sender_name: event.message.sender_name || event.message.sender_email || target.last_sender_name,
                unread_count: event.message.sender_id === me.id ? target.unread_count : target.unread_count + 1,
              };
              return [updated, ...old.slice(0, idx), ...old.slice(idx + 1)];
            });
            if (!foundRoom) {
              void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
            }
            // Clear sender's typing indicator when their message arrives
            setTypingByRoom((prev) => {
              const cur = prev[event.room_id];
              if (!cur) return prev;
              return { ...prev, [event.room_id]: cur.filter((t) => t.userId !== event.message.sender_id) };
            });
            // Show live in-app toast when user is on another page
            if (event.message.sender_id !== me.id && window.location.pathname !== "/messages") {
              const sender = event.message.sender_name || event.message.sender_email || "Teammate";
              const cleanPreview = event.message.body
                .replace(/\[([^\]]+)\]\(\/(?:deals|properties)\/[0-9a-fA-F-]+\)?/g, "$1")
                .trim()
                .slice(0, 70);
              toast("success", `${sender}: ${cleanPreview || "Sent an attachment"}`);
            }
          } else if (event.type === "room.created") {
            void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
          } else if (event.type === "read.ack") {
            if (event.user_id === me.id) {
              qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) =>
                old?.map((r) => (r.id === event.room_id ? { ...r, unread_count: 0 } : r)),
              );
            }
          } else if (event.type === "presence") {
            qc.setQueryData<ChatDirectoryUser[]>(["chat", "directory"], (old) =>
              old?.map((u) => (u.id === event.user_id ? { ...u, is_online: event.is_online } : u)),
            );
            qc.setQueryData<ChatRoom[]>(["chat", "rooms"], (old) =>
              old?.map((r) => ({
                ...r,
                members: r.members.map((m) => (m.user_id === event.user_id ? { ...m, is_online: event.is_online } : m)),
              })),
            );
          } else if (event.type === "typing") {
            setTypingByRoom((prev) => {
              const list = (prev[event.room_id] ?? []).filter(
                (t) => t.userId !== event.user_id && t.expiresAt > Date.now(),
              );
              if (event.is_typing) {
                list.push({
                  userId: event.user_id,
                  userName: event.user_name ?? "Teammate",
                  expiresAt: Date.now() + 4000,
                });
              }
              return { ...prev, [event.room_id]: list };
            });
          }
        };

        ws.onclose = () => {
          setConnected(false);
          if (wsRef.current === ws) wsRef.current = null;
          if (!cancelled) {
            const delay = Math.min(10000, 1000 * Math.pow(1.5, attempt));
            attempt += 1;
            reconnectTimer = window.setTimeout(() => void connect(), delay);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        if (!cancelled) {
          const delay = Math.min(10000, 1500 * Math.pow(1.5, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(() => void connect(), delay);
        }
      }
    }

    void connect();

    // Periodically prune stale typing indicators
    const pruneTimer = window.setInterval(() => {
      const now = Date.now();
      setTypingByRoom((prev) => {
        let changed = false;
        const next: Record<string, TypingEntry[]> = {};
        for (const [rid, list] of Object.entries(prev)) {
          const filtered = list.filter((t) => t.expiresAt > now);
          if (filtered.length !== list.length) changed = true;
          if (filtered.length > 0) next[rid] = filtered;
        }
        return changed ? next : prev;
      });
    }, 2000);

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(pruneTimer);
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
    };
  }, [enabled, me.tenant_id, qc]);

  const sendTyping = useCallback((roomId: string, isTyping: boolean) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "typing", room_id: roomId, is_typing: isTyping }));
    }
  }, []);

  return (
    <ChatContext.Provider value={{ connected, typingByRoom, sendTyping }}>
      {children}
    </ChatContext.Provider>
  );
}

export function useChatSocket() {
  return useContext(ChatContext);
}
