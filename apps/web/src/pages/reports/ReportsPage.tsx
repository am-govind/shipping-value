import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router-dom";

import { Badge, Button, Card, Field, Select, Table } from "../../components/ui";
import { api, openAuthenticatedFile } from "../../lib/api";

const DONUT_COLORS = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#64748b"];

function formatLabel(s: string) {
  return s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ReportsPage() {
  const { section = "overview" } = useParams();
  const [timeRange, setTimeRange] = useState("this_month");
  const [staffId, setStaffId] = useState("");
  const [source, setSource] = useState("");
  const [primarySource, setPrimarySource] = useState("");

  const queryParams = {
    time_range: timeRange,
    ...(staffId ? { staff_id: staffId } : {}),
    ...(source ? { source } : {}),
    ...(primarySource ? { primary_source: primarySource } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: ["reports", "company-summary", queryParams],
    queryFn: () => api.reports.companySummary(queryParams),
  });

  const kpis = data?.kpis;
  const stageDist = data?.stage_distribution ?? [];
  const sourceDist = data?.source_distribution ?? [];
  const maxStage = Math.max(1, ...stageDist.map((s) => s.count));

  // Donut arc calculation
  const totalSrc = sourceDist.reduce((acc, s) => acc + s.count, 0) || 1;
  let cumulative = 0;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="stack" style={{ gap: "18px" }}>
      {/* Header */}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div className="stack" style={{ gap: "2px" }}>
          <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>
            {section === "overview"
              ? "Quick Summary"
              : section === "stages"
                ? "Stage Analysis"
                : section === "sources"
                  ? "Source Quality"
                  : section === "team"
                    ? "Team Performance"
                    : section === "funnel"
                      ? "Lead Funnel"
                      : "Company Snapshot"}
          </h1>
          <span className="muted" style={{ fontSize: "13px" }}>
            High-level snapshot: leads, follow-ups, site visits, deals, and source mix.
          </span>
        </div>

        <div className="row" style={{ gap: "8px" }}>
          <Button size="sm" onClick={() => window.print()}>
            Download PDF
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void openAuthenticatedFile(api.reports.companySummaryCsvUrl(queryParams), `company-summary-${timeRange}.csv`)}
          >
            Download Excel
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <div className="grid grid-4" style={{ gap: "12px" }}>
          <Field label="Time Range">
            <Select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value)}
              options={[
                { value: "this_month", label: "This Month" },
                { value: "7d", label: "Last 7 Days" },
                { value: "30d", label: "Last 30 Days" },
                { value: "90d", label: "Last 90 Days" },
                { value: "all", label: "All Time" },
              ]}
            />
          </Field>
          <Field label="Staff">
            <Select
              value={staffId}
              placeholder="All staff"
              onChange={(e) => setStaffId(e.target.value)}
              options={(data?.filters.staff_options ?? []).map((s) => ({ value: s.id, label: s.name }))}
            />
          </Field>
          <Field label="Sources">
            <Select
              value={source}
              placeholder="All sources"
              onChange={(e) => setSource(e.target.value)}
              options={(data?.filters.source_options ?? []).map((s) => ({ value: s, label: formatLabel(s) }))}
            />
          </Field>
          <Field label="Primary Sources">
            <Select
              value={primarySource}
              placeholder="All primary sources"
              onChange={(e) => setPrimarySource(e.target.value)}
              options={(data?.filters.primary_source_options ?? []).map((s) => ({ value: s, label: formatLabel(s) }))}
            />
          </Field>
        </div>
      </Card>

      {isLoading && <p className="muted">Loading company summary...</p>}

      {data && section === "overview" && (
        <>
          {/* KPI Row 1: Leads */}
          <div className="grid grid-4">
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>TOTAL LEADS</div>
              <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "6px" }}>{kpis?.total_leads ?? 0}</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>UNASSIGNED LEADS</div>
              <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "6px" }}>{kpis?.unassigned_leads ?? 0}</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>PIPELINE STAGES</div>
              <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "6px" }}>{kpis?.pipeline_stages ?? 0}</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>LEAD SOURCES</div>
              <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "6px" }}>{kpis?.lead_sources ?? 0}</div>
            </Card>
          </div>

          {/* KPI Row 2: Company-wide Activity */}
          <div className="grid grid-4">
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>ACTIVE DEALS</div>
              <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>{kpis?.active_deals ?? 0}</div>
              <div className="muted" style={{ fontSize: "12px", marginTop: "2px" }}>{kpis?.closed_won_deals ?? 0} closed won</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>PROPERTIES &amp; OWNERS</div>
              <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>{kpis?.properties ?? 0}</div>
              <div className="muted" style={{ fontSize: "12px", marginTop: "2px" }}>{kpis?.owners ?? 0} owners</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>CALLS &amp; VISITS</div>
              <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>{kpis?.calls_logged ?? 0}</div>
              <div className="muted" style={{ fontSize: "12px", marginTop: "2px" }}>{kpis?.calls_connected ?? 0} connected · {kpis?.site_visits ?? 0} visits</div>
            </Card>
            <Card>
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em" }}>WHATSAPP SENT</div>
              <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>{kpis?.whatsapp_messages_sent ?? 0}</div>
              <div className="muted" style={{ fontSize: "12px", marginTop: "2px" }}>{kpis?.whatsapp_conversations ?? 0} chats · {kpis?.whatsapp_broadcasts ?? 0} broadcasts</div>
            </Card>
          </div>

          {/* Leads Overview Charts */}
          <div className="stack" style={{ gap: "6px" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>Leads Overview</h2>
              <span className="muted" style={{ fontSize: "12px" }}>Distribution by pipeline stage and lead source.</span>
            </div>

            <div className="grid grid-2" style={{ gap: "16px", alignItems: "stretch" }}>
              {/* Bar Chart: Lead Stage Distribution */}
              <Card title="Lead Stage Distribution">
                {stageDist.length === 0 ? (
                  <p className="muted">No lead data in this filter range.</p>
                ) : (
                  <div style={{ display: "flex", alignItems: "flex-end", gap: "14px", height: "230px", paddingTop: "24px", overflowX: "auto" }}>
                    {stageDist.map((s) => {
                      const barH = Math.max(8, Math.round((s.count / maxStage) * 165));
                      return (
                        <div key={s.stage} style={{ flex: 1, minWidth: "52px", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 600 }}>{s.count}</span>
                          <div
                            title={`${formatLabel(s.stage)}: ${s.count} (${s.percentage}%)`}
                            style={{
                              width: "28px",
                              height: `${barH}px`,
                              background: "var(--primary)",
                              borderRadius: "6px 6px 0 0",
                              transition: "height 0.2s ease",
                            }}
                          />
                          <span className="muted" style={{ fontSize: "11px", textAlign: "center", lineHeight: 1.2 }}>
                            {formatLabel(s.stage)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Donut Chart: Lead Source Distribution */}
              <Card title="Lead Source Distribution">
                {sourceDist.length === 0 ? (
                  <p className="muted">No source data in this filter range.</p>
                ) : (
                  <div className="stack" style={{ gap: "16px", alignItems: "center" }}>
                    <svg width="160" height="160" viewBox="0 0 160 160">
                      <g transform="translate(80, 80) rotate(-90)">
                        {sourceDist.map((s, idx) => {
                          const frac = s.count / totalSrc;
                          const dash = frac * circumference;
                          const offset = -cumulative * circumference;
                          cumulative += frac;
                          return (
                            <circle
                              key={s.source}
                              r={radius}
                              cx={0}
                              cy={0}
                              fill="transparent"
                              stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                              strokeWidth={22}
                              strokeDasharray={`${dash} ${circumference}`}
                              strokeDashoffset={offset}
                            />
                          );
                        })}
                      </g>
                      <text x="80" y="78" textAnchor="middle" fill="var(--text)" fontSize="20" fontWeight="700">
                        {kpis?.total_leads ?? 0}
                      </text>
                      <text x="80" y="96" textAnchor="middle" fill="var(--muted)" fontSize="11">
                        Leads
                      </text>
                    </svg>

                    <div className="row" style={{ gap: "12px", flexWrap: "wrap", justifyContent: "center" }}>
                      {sourceDist.map((s, idx) => (
                        <div key={s.source} className="row" style={{ gap: "6px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            style={{
                              width: "10px",
                              height: "10px",
                              borderRadius: "50%",
                              background: DONUT_COLORS[idx % DONUT_COLORS.length],
                              display: "inline-block",
                            }}
                          />
                          <span>{formatLabel(s.source)}</span>
                          <strong className="muted">{s.count} ({s.percentage}%)</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      {data && section === "stages" && (
        <Card title="Stage Analysis">
          <Table
            columns={[
              { key: "stage", header: "Stage", render: (r) => <Badge tone="info">{formatLabel(r.stage)}</Badge> },
              { key: "count", header: "Leads", render: (r) => <strong>{r.count}</strong> },
              {
                key: "share",
                header: "Share",
                render: (r) => (
                  <div className="row" style={{ gap: "10px", alignItems: "center", minWidth: "180px" }}>
                    <div style={{ flex: 1, height: "8px", background: "var(--muted-bg)", borderRadius: "999px", overflow: "hidden" }}>
                      <div style={{ width: `${r.percentage}%`, height: "100%", background: "var(--primary)" }} />
                    </div>
                    <span style={{ fontSize: "12px" }}>{r.percentage}%</span>
                  </div>
                ),
              },
            ]}
            rows={stageDist}
            empty="No stage data available."
          />
        </Card>
      )}

      {data && section === "sources" && (
        <Card title="Source Quality">
          <Table
            columns={[
              { key: "source", header: "Source", render: (r) => <strong>{formatLabel(r.source)}</strong> },
              { key: "total", header: "Total Leads", render: (r) => r.total },
              { key: "qual", header: "Qualified+", render: (r) => r.qualified },
              { key: "booked", header: "Booked", render: (r) => <Badge tone="success">{r.booked}</Badge> },
              { key: "lost", header: "Lost", render: (r) => <Badge tone="danger">{r.lost}</Badge> },
              { key: "conv", header: "Conversion", render: (r) => `${r.conversion_rate}%` },
            ]}
            rows={data.source_quality}
            empty="No source quality data available."
          />
        </Card>
      )}

      {data && section === "team" && (
        <Card title="Team Performance">
          <Table
            columns={[
              { key: "name", header: "Staff Member", render: (r) => <div><strong>{r.name}</strong><div className="muted" style={{ fontSize: "12px" }}>{r.email}</div></div> },
              { key: "leads", header: "Leads Assigned", render: (r) => r.leads_assigned },
              { key: "calls", header: "Calls Logged", render: (r) => `${r.calls_logged} (${r.calls_connected} connected)` },
              { key: "visits", header: "Site Visits", render: (r) => r.site_visits },
              { key: "deals", header: "Deals Owned", render: (r) => r.deals_owned },
              { key: "booked", header: "Booked", render: (r) => <Badge tone="success">{r.booked}</Badge> },
              { key: "conv", header: "Conversion", render: (r) => `${r.conversion_rate}%` },
            ]}
            rows={data.team_performance}
            empty="No team performance data available."
          />
        </Card>
      )}

      {data && section === "funnel" && (
        <Card title="Lead Conversion Funnel">
          <div className="stack" style={{ gap: "12px" }}>
            {data.funnel.map((f) => (
              <div key={f.stage} className="row" style={{ gap: "14px", alignItems: "center" }}>
                <div style={{ width: "150px", fontSize: "13px", fontWeight: 600 }}>{formatLabel(f.stage)}</div>
                <div style={{ flex: 1, height: "26px", background: "var(--muted-bg)", borderRadius: "6px", overflow: "hidden", position: "relative" }}>
                  <div style={{ width: `${Math.max(2, f.from_total_pct)}%`, height: "100%", background: "var(--primary)", borderRadius: "6px" }} />
                </div>
                <div style={{ width: "140px", textAlign: "right", fontSize: "12px" }}>
                  <strong>{f.count}</strong> <span className="muted">({f.from_total_pct}% of total)</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data && section === "company" && (
        <div className="grid grid-3">
          <Card title="Acquisition & Land">
            <div className="stack" style={{ gap: "10px", fontSize: "13px" }}>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Active Deals</span><strong>{kpis?.active_deals}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Closed Won Deals</span><strong>{kpis?.closed_won_deals}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Properties</span><strong>{kpis?.properties}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Owners</span><strong>{kpis?.owners}</strong></div>
            </div>
          </Card>
          <Card title="Sales & Field Ops">
            <div className="stack" style={{ gap: "10px", fontSize: "13px" }}>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Total Leads</span><strong>{kpis?.total_leads}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Unassigned Leads</span><strong>{kpis?.unassigned_leads}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Calls Logged</span><strong>{kpis?.calls_logged}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Site Visits</span><strong>{kpis?.site_visits}</strong></div>
            </div>
          </Card>
          <Card title="WhatsApp & Outreach">
            <div className="stack" style={{ gap: "10px", fontSize: "13px" }}>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Conversations</span><strong>{kpis?.whatsapp_conversations}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Outbound Messages</span><strong>{kpis?.whatsapp_messages_sent}</strong></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">Broadcast Campaigns</span><strong>{kpis?.whatsapp_broadcasts}</strong></div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
