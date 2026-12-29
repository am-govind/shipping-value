import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, LoadingState } from "../../components/ui";
import { api } from "../../lib/api";

export function PriorityQueueCard() {
  const navigate = useNavigate();
  const [urgencyFilter, setUrgencyFilter] = useState<"all" | "critical" | "high">("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [showAll, setShowAll] = useState(false);
  const queue = useQuery({ queryKey: ["priority-queue"], queryFn: api.reports.priorityQueue });

  const items = queue.data?.items ?? [];
  const counts = queue.data?.counts ?? { total: 0, critical: 0, high: 0 };
  const kinds = Array.from(new Set(items.map((i) => i.kind)));

  const filtered = items.filter((i) => {
    if (urgencyFilter !== "all" && i.urgency !== urgencyFilter) return false;
    if (kindFilter !== "all" && i.kind !== kindFilter) return false;
    return true;
  });
  const visible = showAll ? filtered : filtered.slice(0, 5);

  return (
    <Card
      title={
        <span className="row" style={{ gap: 8 }}>
          <span>Priority action queue</span>
          {counts.critical > 0 && <Badge tone="danger">{counts.critical} critical</Badge>}
          {counts.high > 0 && <Badge tone="warning">{counts.high} high</Badge>}
        </span>
      }
      actions={
        <div className="row" style={{ gap: 4 }}>
          <Button size="sm" variant={urgencyFilter === "all" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("all")}>
            All ({items.length})
          </Button>
          <Button size="sm" variant={urgencyFilter === "critical" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("critical")}>
            Critical ({counts.critical})
          </Button>
          <Button size="sm" variant={urgencyFilter === "high" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("high")}>
            High ({counts.high})
          </Button>
        </div>
      }
    >
      {queue.isError ? (
        <div className="inline-error">
          Unable to load priority queue{queue.error instanceof Error ? `: ${queue.error.message}` : "."}
        </div>
      ) : queue.isLoading ? (
        <LoadingState label="Loading priority items…" />
      ) : items.length === 0 ? (
        <Empty>No urgent actions pending for your role right now.</Empty>
      ) : (
        <div className="stack" style={{ gap: "10px" }}>
          {kinds.length > 1 && (
            <div className="row" style={{ gap: 6 }}>
              <Button size="sm" variant={kindFilter === "all" ? "primary" : "default"} onClick={() => setKindFilter("all")}>
                All areas
              </Button>
              {kinds.map((k) => (
                <Button key={k} size="sm" variant={kindFilter === k ? "primary" : "default"} onClick={() => setKindFilter(k)}>
                  {k} ({items.filter((i) => i.kind === k).length})
                </Button>
              ))}
            </div>
          )}

          {visible.length === 0 ? (
            <Empty>No matching items for this filter.</Empty>
          ) : (
            <div className="pq-list">
              {visible.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`pq-row pq-${item.urgency}`}
                  onClick={() => navigate(item.link)}
                >
                  <div className="pq-row-main">
                    <div className="pq-row-top">
                      <span className="pq-kind">{item.kind}</span>
                      <span className="muted small">·</span>
                      <span className="pq-title">{item.title}</span>
                    </div>
                    <div className="pq-sub">{item.subtitle}</div>
                  </div>
                  <div className="pq-row-right">
                    {item.assignee && (
                      <Badge tone="neutral">{item.assignee}</Badge>
                    )}
                    <Badge tone={item.urgency === "critical" ? "danger" : item.urgency === "high" ? "warning" : "info"}>
                      {item.badge}
                    </Badge>
                    <span className="pq-arrow" aria-hidden="true">→</span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {filtered.length > 5 && (
            <div className="pq-footer">
              <Button size="sm" variant="ghost" onClick={() => setShowAll((s) => !s)}>
                {showAll ? "Show top 5 ↑" : `Show all ${filtered.length} items ↓`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
