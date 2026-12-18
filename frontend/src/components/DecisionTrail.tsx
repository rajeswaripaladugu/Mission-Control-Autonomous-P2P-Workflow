/**
 * Decision Trail — Immutable Audit Log.
 * Timeline/Chronicle view with confidence gauges, per-event UUIDs.
 * Export as PDF (print) or JSON.
 */
import React, { useState, useMemo } from "react";
import { FileText, Download, Filter, Sparkles, ChevronDown, ChevronRight } from "lucide-react";
import { AuditEvent } from "../types";

interface DecisionTrailProps {
  events: AuditEvent[];
  workflowId: string;
}

const AGENT_COLORS: Record<string, string> = {
  supervisor:      "#3b82f6",
  extractor:       "#22c55e",
  policy_verifier: "#f59e0b",
  hitl_gate:       "#a855f7",
  executor:        "#06b6d4",
  repair:          "#ef4444",
  rollback:        "#dc2626",
};

const EVENT_LABELS: Record<string, string> = {
  node_enter:      "Node Enter",
  tool_call:       "Tool Call",
  self_correction: "Self-Correction",
  decision:        "Decision",
  error:           "Error",
  hitl_request:    "HITL Request",
  hitl_response:   "HITL Response",
  state_transition:"State Transition",
};

// ─── Confidence Gauge ─────────────────────────────────────────────────────────
function ConfidenceGauge({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color = pct >= 70 ? "#22c55e" : pct >= 40 ? "#f59e0b" : "#ef4444";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: "80px" }}>
      <div style={{ flex: 1, height: "4px", background: "#1f2937", borderRadius: "2px", overflow: "hidden" }}>
        <div style={{
          width: `${pct}%`, height: "100%", background: color,
          borderRadius: "2px", boxShadow: `0 0 4px ${color}88`,
          transition: "width 0.5s ease",
        }} />
      </div>
      <span style={{ color, fontSize: "10px", fontWeight: 600, minWidth: "30px" }}>{pct}%</span>
    </div>
  );
}

// ─── Extract confidence from event ───────────────────────────────────────────
function extractConfidence(event: AuditEvent): number | null {
  if (event.tool_input?.extraction_confidence != null) return event.tool_input.extraction_confidence;
  if (event.tool_input?.risk_score != null) return 1 - event.tool_input.risk_score;
  if (event.tool_input?.confidence != null) return event.tool_input.confidence;
  if (event.event_type === "hitl_response" && event.thought?.includes("approved")) return 1;
  return null;
}

// ─── Timeline Event Card ──────────────────────────────────────────────────────
function TimelineEntry({ event, index }: { event: AuditEvent; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const color = AGENT_COLORS[event.agent_name] || "#6b7280";
  const confidence = extractConfidence(event);
  const isCorrection = event.is_self_correction;

  return (
    <div style={{ display: "flex", gap: "12px", padding: "0 16px" }}>
      {/* Timeline spine */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "24px", flexShrink: 0 }}>
        <div style={{
          width: "12px", height: "12px", borderRadius: "50%", flexShrink: 0, marginTop: "14px",
          background: isCorrection ? "#ef4444" : color,
          boxShadow: isCorrection ? "0 0 8px #ef4444" : `0 0 6px ${color}88`,
          border: `2px solid ${isCorrection ? "#dc2626" : color}`,
        }} />
        <div style={{ flex: 1, width: "1px", background: "#1f2937", minHeight: "16px" }} />
      </div>

      {/* Card */}
      <div
        style={{
          flex: 1, marginBottom: "4px",
          background: isCorrection ? "#120808" : "#0d1117",
          border: `1px solid ${isCorrection ? "#ef444433" : "#1f2937"}`,
          borderRadius: "8px", overflow: "hidden",
          transition: "border-color 0.2s",
        }}
      >
        {/* Card header */}
        <div
          onClick={() => setExpanded((p) => !p)}
          style={{
            padding: "10px 14px", cursor: "pointer",
            display: "flex", alignItems: "center", gap: "8px",
          }}
        >
          <span style={{ color: "#4b5563", fontSize: "10px", minWidth: "20px" }}>#{event.sequence_number}</span>

          {/* Agent chip */}
          <span style={{
            background: color + "22", color, border: `1px solid ${color}44`,
            borderRadius: "10px", fontSize: "10px", fontWeight: 700,
            padding: "1px 8px", whiteSpace: "nowrap",
          }}>
            {event.agent_name}
          </span>

          {/* Event type */}
          <span style={{ color: "#9ca3af", fontSize: "11px" }}>
            {EVENT_LABELS[event.event_type] || event.event_type}
          </span>

          {isCorrection && (
            <span style={{
              display: "inline-flex", alignItems: "center", gap: "3px",
              color: "#ef4444", fontSize: "10px", fontWeight: 700,
            }}>
              <Sparkles size={10} /> CORRECTED
            </span>
          )}

          {/* Confidence gauge */}
          {confidence != null && (
            <div style={{ marginLeft: "auto", marginRight: "8px" }}>
              <ConfidenceGauge value={confidence} />
            </div>
          )}

          {/* Timestamp + expand */}
          <span style={{ color: "#4b5563", fontSize: "10px", whiteSpace: "nowrap" }}>
            {new Date(event.timestamp).toLocaleTimeString()}
          </span>
          {expanded
            ? <ChevronDown size={12} color="#4b5563" />
            : <ChevronRight size={12} color="#4b5563" />
          }
        </div>

        {/* Thought preview (collapsed) */}
        {!expanded && event.thought && (
          <div style={{
            padding: "0 14px 10px",
            color: "#6b7280", fontSize: "11px",
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>
            {event.thought}
          </div>
        )}

        {/* Expanded details */}
        {expanded && (
          <div style={{ borderTop: "1px solid #1f2937", padding: "12px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
            {event.thought && (
              <div>
                <div style={{ color: "#4b5563", fontSize: "9px", letterSpacing: "0.1em", marginBottom: "4px" }}>REASONING</div>
                <p style={{ color: "#d1d5db", fontSize: "12px", lineHeight: 1.6, margin: 0 }}>{event.thought}</p>
              </div>
            )}

            {event.tool_name && (
              <div>
                <div style={{ color: "#4b5563", fontSize: "9px", letterSpacing: "0.1em", marginBottom: "4px" }}>TOOL CALLED</div>
                <code style={{
                  background: "#0c1a2e", color: "#60a5fa",
                  padding: "2px 8px", borderRadius: "4px", fontSize: "11px",
                }}>{event.tool_name}()</code>
              </div>
            )}

            {event.tool_input && (
              <div>
                <div style={{ color: "#4b5563", fontSize: "9px", letterSpacing: "0.1em", marginBottom: "4px" }}>TOOL INPUT (SOURCE CITATION)</div>
                <pre style={{
                  color: "#86efac", fontSize: "10px", background: "#0a0f1e",
                  padding: "8px", borderRadius: "6px", overflow: "auto",
                  maxHeight: "180px", margin: 0,
                }}>{JSON.stringify(event.tool_input, null, 2)}</pre>
              </div>
            )}

            {/* Metrics row */}
            <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
              {event.model_used && (
                <span style={{ color: "#6b7280", fontSize: "10px" }}>
                  🤖 <span style={{ color: "#9ca3af" }}>{event.model_used}</span>
                </span>
              )}
              {event.duration_ms && (
                <span style={{ color: "#6b7280", fontSize: "10px" }}>
                  ⏱ <span style={{ color: "#fcd34d" }}>{event.duration_ms}ms</span>
                </span>
              )}
              {event.tokens_used && (
                <span style={{ color: "#6b7280", fontSize: "10px" }}>
                  🔢 <span style={{ color: "#a78bfa" }}>{event.tokens_used} tokens</span>
                </span>
              )}
              <span style={{ color: "#374151", fontSize: "10px", marginLeft: "auto", fontFamily: "monospace" }}>
                {event.event_id}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
const selectStyle: React.CSSProperties = {
  background: "#111827", border: "1px solid #374151",
  borderRadius: "6px", color: "#9ca3af", fontSize: "11px",
  padding: "4px 8px", cursor: "pointer", outline: "none",
};

export default function DecisionTrail({ events, workflowId }: DecisionTrailProps) {
  const [filterAgent, setFilterAgent] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [showCorrectionsOnly, setShowCorrectionsOnly] = useState(false);

  const agents = useMemo(() => ["all", ...new Set(events.map((e) => e.agent_name))], [events]);
  const eventTypes = useMemo(() => ["all", ...new Set(events.map((e) => e.event_type))], [events]);

  const filtered = useMemo(() => events.filter((e) => {
    if (filterAgent !== "all" && e.agent_name !== filterAgent) return false;
    if (filterType !== "all" && e.event_type !== filterType) return false;
    if (showCorrectionsOnly && !e.is_self_correction) return false;
    return true;
  }), [events, filterAgent, filterType, showCorrectionsOnly]);

  // JSON export
  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify({ workflow_id: workflowId, exported_at: new Date().toISOString(), events }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-trail-${workflowId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // PDF export via print
  const handleExportPDF = () => {
    const printContent = `
      <html><head><title>Audit Trail — ${workflowId}</title>
      <style>
        body { font-family: monospace; font-size: 11px; color: #000; background: #fff; padding: 24px; }
        h1 { font-size: 16px; margin-bottom: 4px; }
        .meta { color: #666; font-size: 10px; margin-bottom: 24px; }
        table { width: 100%; border-collapse: collapse; }
        th { background: #f3f4f6; padding: 6px 8px; text-align: left; font-size: 10px; border: 1px solid #e5e7eb; }
        td { padding: 6px 8px; border: 1px solid #e5e7eb; vertical-align: top; font-size: 10px; }
        .correction { background: #fff5f5; }
        .badge { background: #fee2e2; color: #dc2626; padding: 1px 4px; border-radius: 3px; }
        .thought { color: #374151; max-width: 400px; }
        @page { size: A4; margin: 16mm; }
      </style></head><body>
      <h1>P2P Mission Control — Audit Trail</h1>
      <div class="meta">Workflow ID: ${workflowId} | Exported: ${new Date().toLocaleString()} | ${events.length} events</div>
      <table>
        <thead><tr><th>#</th><th>Time</th><th>Agent</th><th>Event</th><th>Thought</th><th>Model</th><th>ms</th></tr></thead>
        <tbody>
          ${events.map((e) => `
            <tr class="${e.is_self_correction ? "correction" : ""}">
              <td>${e.sequence_number}</td>
              <td>${new Date(e.timestamp).toLocaleTimeString()}</td>
              <td>${e.agent_name}${e.is_self_correction ? ' <span class="badge">⚡ SC</span>' : ""}</td>
              <td>${e.event_type}</td>
              <td class="thought">${(e.thought || e.tool_name || "").slice(0, 120)}</td>
              <td>${e.model_used || "—"}</td>
              <td>${e.duration_ms ?? "—"}</td>
            </tr>`).join("")}
        </tbody>
      </table>
      </body></html>
    `;
    const win = window.open("", "_blank");
    if (win) { win.document.write(printContent); win.document.close(); win.print(); }
  };

  return (
    <div style={{ background: "#0d1117", borderRadius: "12px", border: "1px solid #1f2937", overflow: "hidden", height: "100%", display: "flex", flexDirection: "column" }}>

      {/* Header */}
      <div style={{ padding: "14px 16px", borderBottom: "1px solid #1f2937", display: "flex", alignItems: "center", justifyContent: "space-between", background: "#0a0f1e" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <FileText size={16} color="#60a5fa" />
          <span style={{ color: "#f9fafb", fontSize: "14px", fontWeight: 700 }}>Decision Trail</span>
          <span style={{ background: "#1e3a5f", color: "#60a5fa", fontSize: "10px", padding: "2px 8px", borderRadius: "10px", fontWeight: 600 }}>
            IMMUTABLE
          </span>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleExportPDF} style={{
            background: "#111827", border: "1px solid #374151", borderRadius: "6px",
            color: "#9ca3af", fontSize: "11px", padding: "4px 10px", cursor: "pointer",
            display: "flex", alignItems: "center", gap: "4px",
          }}>
            <FileText size={11} /> Export PDF
          </button>
          <button onClick={handleExportJSON} style={{
            background: "#111827", border: "1px solid #374151", borderRadius: "6px",
            color: "#9ca3af", fontSize: "11px", padding: "4px 10px", cursor: "pointer",
            display: "flex", alignItems: "center", gap: "4px",
          }}>
            <Download size={11} /> Export JSON
          </button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ padding: "10px 16px", borderBottom: "1px solid #1f2937", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <Filter size={12} color="#4b5563" />
        <select value={filterAgent} onChange={(e) => setFilterAgent(e.target.value)} style={selectStyle}>
          {agents.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={filterType} onChange={(e) => setFilterType(e.target.value)} style={selectStyle}>
          {eventTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
          <input type="checkbox" checked={showCorrectionsOnly} onChange={(e) => setShowCorrectionsOnly(e.target.checked)} style={{ accentColor: "#ef4444" }} />
          <span style={{ color: "#ef4444", fontSize: "11px", display: "flex", alignItems: "center", gap: "3px" }}>
            <Sparkles size={10} /> Corrections only
          </span>
        </label>
        <span style={{ color: "#4b5563", fontSize: "11px", marginLeft: "auto" }}>
          {filtered.length} / {events.length}
        </span>
      </div>

      {/* Timeline */}
      <div style={{ overflowY: "auto", flex: 1, paddingTop: "8px", paddingBottom: "16px" }}>
        {filtered.length === 0 ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "120px", color: "#374151", fontSize: "13px" }}>
            No events match filters
          </div>
        ) : (
          filtered.map((event, i) => (
            <TimelineEntry key={event.event_id} event={event} index={i} />
          ))
        )}
      </div>
    </div>
  );
}
