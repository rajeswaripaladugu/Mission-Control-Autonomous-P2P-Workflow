/**
 * Reasoning Feed — Real-time scrolling log of every agent "thought."
 * Markdown rendering, Lucide status icons, source citation badges.
 */
import React, { useEffect, useRef, useState } from "react";
import { Loader2, Wrench, Sparkles, Target, AlertCircle, ArrowRight, CheckCircle, User, Link } from "lucide-react";
import { AuditEvent } from "../types";

interface ReasoningFeedProps {
  events: AuditEvent[];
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

// ─── Inline markdown renderer (no external dep) ───────────────────────────────
function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    // Code blocks
    if (line.startsWith("```") || line.startsWith("    ")) {
      return (
        <code key={i} style={{
          display: "block", background: "#0a0f1e", color: "#86efac",
          padding: "2px 8px", borderRadius: "4px", fontSize: "10px",
          fontFamily: "monospace", margin: "2px 0",
        }}>{line.replace(/^```\w*/, "").replace(/^    /, "")}</code>
      );
    }
    // Bold + inline code
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <span key={i} style={{ display: "block", lineHeight: 1.6 }}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={j} style={{ color: "#f9fafb" }}>{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code key={j} style={{
                background: "#0c1a2e", color: "#60a5fa", padding: "1px 5px",
                borderRadius: "3px", fontSize: "10px", fontFamily: "monospace",
              }}>{part.slice(1, -1)}</code>
            );
          }
          return <span key={j}>{part}</span>;
        })}
      </span>
    );
  });
}

// ─── Status icon per event type ───────────────────────────────────────────────
function EventIcon({ type, isActive }: { type: string; isActive: boolean }) {
  const size = 13;
  const style: React.CSSProperties = isActive
    ? { animation: "spin 1s linear infinite" }
    : {};

  switch (type) {
    case "node_enter":   return <Loader2 size={size} color="#6b7280" style={style} />;
    case "tool_call":    return <Wrench size={size} color="#60a5fa" />;
    case "self_correction": return <Sparkles size={size} color="#ef4444" />;
    case "decision":     return <Target size={size} color="#f59e0b" />;
    case "error":        return <AlertCircle size={size} color="#ef4444" />;
    case "hitl_request": return <User size={size} color="#a855f7" />;
    case "hitl_response": return <CheckCircle size={size} color="#22c55e" />;
    default:             return <ArrowRight size={size} color="#4b5563" />;
  }
}

// ─── Citation badge (mocked PDF highlight) ───────────────────────────────────
function CitationBadge({ toolName, toolInput }: { toolName: string; toolInput?: any }) {
  const [showPopup, setShowPopup] = useState(false);

  // Extract key evidence from tool input for citation
  const evidence = toolInput
    ? Object.entries(toolInput)
        .filter(([k]) => ["vendor_name", "invoice_number", "total_amount", "reasoning"].includes(k))
        .slice(0, 3)
    : [];

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <button
        onClick={() => setShowPopup((p) => !p)}
        title="View source citation"
        style={{
          background: "#0c1a2e", border: "1px solid #1e3a5f",
          borderRadius: "4px", padding: "1px 6px",
          cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px",
          color: "#60a5fa", fontSize: "10px",
        }}
      >
        <Link size={10} /> citation
      </button>
      {showPopup && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, zIndex: 200,
          background: "#111827", border: "1px solid #374151",
          borderRadius: "8px", padding: "10px 12px", minWidth: "240px",
          boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
        }}>
          <div style={{ color: "#9ca3af", fontSize: "9px", letterSpacing: "0.1em", marginBottom: "6px" }}>
            📄 EXTRACTED FROM DOCUMENT
          </div>
          {evidence.map(([k, v]) => (
            <div key={k} style={{
              padding: "4px 0", borderBottom: "1px solid #1f2937",
              display: "flex", gap: "8px", alignItems: "flex-start",
            }}>
              <span style={{
                background: "#1e3a5f", color: "#60a5fa",
                fontSize: "9px", padding: "1px 5px", borderRadius: "3px",
                whiteSpace: "nowrap", marginTop: "1px",
              }}>{k}</span>
              <span style={{ color: "#d1d5db", fontSize: "10px", wordBreak: "break-all" }}>
                {String(v).slice(0, 60)}{String(v).length > 60 ? "…" : ""}
              </span>
            </div>
          ))}
          <div style={{ color: "#374151", fontSize: "9px", marginTop: "6px", fontFamily: "monospace" }}>
            Tool: {toolName}()
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Event Row ────────────────────────────────────────────────────────────────
function EventRow({ event, isLatest }: { event: AuditEvent; isLatest: boolean }) {
  const color = AGENT_COLORS[event.agent_name] || "#6b7280";
  const isSelfCorrection = event.is_self_correction;
  const isActive = isLatest && event.event_type === "node_enter";

  return (
    <div style={{
      padding: "10px 14px",
      borderBottom: "1px solid #111827",
      borderLeft: `3px solid ${isSelfCorrection ? "#ef4444" : color}`,
      background: isSelfCorrection
        ? "#1a0808"
        : isLatest
        ? "#0d1827"
        : "transparent",
      transition: "background 0.3s",
    }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "5px", flexWrap: "wrap" }}>
        <EventIcon type={event.event_type} isActive={isActive} />
        <span style={{ color, fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em" }}>
          {event.agent_name.toUpperCase().replace(/_/g, "_")}
        </span>
        <span style={{ color: "#4b5563", fontSize: "10px" }}>
          {event.event_type.replace(/_/g, " ")}
        </span>

        {isSelfCorrection && (
          <span style={{
            background: "#7f1d1d", color: "#fca5a5",
            fontSize: "9px", fontWeight: 700, padding: "1px 6px",
            borderRadius: "8px", border: "1px solid #ef4444",
            display: "inline-flex", alignItems: "center", gap: "3px",
          }}>
            <Sparkles size={9} /> SELF-CORRECTED
          </span>
        )}

        {event.tool_name && (
          <CitationBadge toolName={event.tool_name} toolInput={event.tool_input} />
        )}

        <div style={{ marginLeft: "auto", display: "flex", gap: "8px", alignItems: "center" }}>
          {event.model_used && (
            <span style={{ color: "#374151", fontSize: "9px" }}>
              {event.model_used.replace("models/", "")}
            </span>
          )}
          <span style={{ color: "#374151", fontSize: "9px" }}>
            {new Date(event.timestamp).toLocaleTimeString()}
          </span>
        </div>
      </div>

      {/* Thought — rendered as markdown */}
      {event.thought && (
        <div style={{ color: "#d1d5db", fontSize: "12px", lineHeight: "1.5", fontFamily: "monospace" }}>
          {renderMarkdown(event.thought)}
        </div>
      )}

      {/* Tool call badge */}
      {event.tool_name && (
        <div style={{ marginTop: "5px" }}>
          <span style={{
            background: "#0c1a2e", color: "#60a5fa", fontSize: "10px",
            padding: "2px 8px", borderRadius: "4px",
            fontFamily: "monospace", border: "1px solid #1e3a5f",
            display: "inline-flex", alignItems: "center", gap: "4px",
          }}>
            <Wrench size={10} /> {event.tool_name}()
          </span>
        </div>
      )}

      {/* Metrics */}
      {(event.duration_ms || event.tokens_used) && (
        <div style={{ display: "flex", gap: "12px", marginTop: "4px" }}>
          {event.duration_ms && (
            <span style={{ color: "#4b5563", fontSize: "10px" }}>⏱ {event.duration_ms}ms</span>
          )}
          {event.tokens_used && (
            <span style={{ color: "#4b5563", fontSize: "10px" }}>🔢 {event.tokens_used} tok</span>
          )}
        </div>
      )}
    </div>
  );
}

export default function ReasoningFeed({ events }: ReasoningFeedProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events.length]);

  const corrections = events.filter((e) => e.is_self_correction).length;

  return (
    <div style={{ height: "100%", overflowY: "auto", background: "#0d1117", borderRadius: "8px", border: "1px solid #1f2937" }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {/* Header */}
      <div style={{
        position: "sticky", top: 0, background: "#0d1117",
        borderBottom: "1px solid #1f2937", padding: "10px 14px",
        display: "flex", alignItems: "center", justifyContent: "space-between", zIndex: 10,
      }}>
        <span style={{ color: "#f9fafb", fontSize: "13px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
          <Loader2 size={14} color="#3b82f6" />
          Reasoning Feed
        </span>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          {corrections > 0 && (
            <span style={{ color: "#ef4444", fontSize: "11px", display: "flex", alignItems: "center", gap: "4px" }}>
              <Sparkles size={11} /> {corrections} corrections
            </span>
          )}
          <span style={{ color: "#4b5563", fontSize: "11px" }}>{events.length} events</span>
        </div>
      </div>

      {events.length === 0 ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "200px", color: "#374151", fontSize: "13px", gap: "8px" }}>
          <Loader2 size={16} color="#374151" style={{ animation: "spin 2s linear infinite" }} />
          Waiting for workflow events...
        </div>
      ) : (
        events.map((event, i) => (
          <EventRow key={event.event_id} event={event} isLatest={i === events.length - 1} />
        ))
      )}

      <div ref={bottomRef} />
    </div>
  );
}
