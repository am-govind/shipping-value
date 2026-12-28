/**
 * ChatProvider — maintains a single live WebSocket connection for the active tenant user,
 * syncs React Query caches on incoming messages/presence/read-acks, and tracks typing state.
 */

import type { ChatMessage, ChatWsEvent } from "@landcrm/domain";
import { P } from "@landcrm/domain";
import { useQueryClient } from "@tanstack/react-query";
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
            qc.setQueryData<ChatMessage[]>(["chat", "messages", event.room_id], (old) => {
              if (!old) return [event.message];
              if (old.some((m) => m.id === event.message.id)) return old;
              return [...old, event.message];
            });
            void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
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
          } else if (event.type === "room.created" || event.type === "read.ack") {
            void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
          } else if (event.type === "presence") {
            void qc.invalidateQueries({ queryKey: ["chat", "rooms"] });
            void qc.invalidateQueries({ queryKey: ["chat", "directory"] });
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
