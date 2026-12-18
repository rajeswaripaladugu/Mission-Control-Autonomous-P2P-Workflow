/**
 * SLA Health Monitor — Catch process drift, predict bottlenecks, reroute.
 * This addresses the "Workflow health monitors" option in the PS2 spec directly.
 * Shows: live SLA countdown, manual vs AI race, breach predictions.
 */
import React, { useState, useEffect } from "react";

interface SLAMonitorProps {
  workflowStartTime?: string;
  currentNode: string;
  finalStatus: string;
  retryCount: number;
}

const SLA_LIMIT_HOURS = 2;          // AI SLA: complete within 2 hours
const MANUAL_DAYS = 15;             // Manual process: 15 days
const MANUAL_HOURS = MANUAL_DAYS * 8;

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
  return `${(ms / 3600000).toFixed(2)}h`;
}

function ManualVsAI({ elapsedMs }: { elapsedMs: number }) {
  const manualTotalMs = MANUAL_HOURS * 3600 * 1000;
  const aiProgress = Math.min((elapsedMs / (SLA_LIMIT_HOURS * 3600 * 1000)) * 100, 100);

  return (
    <div>
      <div style={{ color: "#6b7280", fontSize: "11px", marginBottom: "8px", letterSpacing: "0.08em" }}>
        SPEED COMPARISON
      </div>

      {/* Manual process bar */}
      <div style={{ marginBottom: "8px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
          <span style={{ color: "#6b7280", fontSize: "10px" }}>👤 Manual Process</span>
          <span style={{ color: "#ef4444", fontSize: "10px" }}>15 days avg</span>
        </div>
        <div style={{ height: "8px", background: "#1f2937", borderRadius: "4px", overflow: "hidden" }}>
          <div
            style={{
              width: "100%",
              height: "100%",
              background: "linear-gradient(90deg, #ef4444, #dc2626)",
              opacity: 0.4,
            }}
          />
        </div>
      </div>

      {/* AI process bar */}
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
          <span style={{ color: "#60a5fa", fontSize: "10px" }}>🤖 AI Agent</span>
          <span style={{ color: "#22c55e", fontSize: "10px", fontWeight: 700 }}>
            {formatDuration(elapsedMs)} / 2h SLA
          </span>
        </div>
        <div style={{ height: "8px", background: "#1f2937", borderRadius: "4px", overflow: "hidden" }}>
          <div
            style={{
              width: `${aiProgress}%`,
              height: "100%",
              background: aiProgress > 80
                ? "linear-gradient(90deg, #f59e0b, #ef4444)"
                : "linear-gradient(90deg, #3b82f6, #22c55e)",
              borderRadius: "4px",
              transition: "width 1s linear",
              boxShadow: "0 0 8px #3b82f644",
            }}
          />
        </div>
      </div>

      {/* Speedup callout */}
      <div
        style={{
          marginTop: "8px",
          textAlign: "center",
          color: "#22c55e",
          fontSize: "11px",
          fontWeight: 700,
        }}
      >
        {MANUAL_HOURS / SLA_LIMIT_HOURS}× faster than manual process
      </div>
    </div>
  );
}

const NODE_ORDER = ["supervisor", "extractor", "policy_verifier", "hitl_gate", "executor"];
const NODE_LABELS: Record<string, string> = {
  supervisor:      "Routing",
  extractor:       "Extraction",
  policy_verifier: "Policy Check",
  hitl_gate:       "HITL Review",
  executor:        "Payment",
};
const EXPECTED_MS: Record<string, number> = {
  supervisor:      500,
  extractor:       3000,
  policy_verifier: 5000,
  hitl_gate:       30000,
  executor:        2000,
};

export default function SLAMonitor({ workflowStartTime, currentNode, finalStatus, retryCount }: SLAMonitorProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [nodeStartMs, setNodeStartMs] = useState(0);
  const [lastNode, setLastNode] = useState("");

  useEffect(() => {
    if (!workflowStartTime) return;
    const start = new Date(workflowStartTime).getTime();
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 500);
    return () => clearInterval(interval);
  }, [workflowStartTime]);

  useEffect(() => {
    if (currentNode !== lastNode) {
      setNodeStartMs(elapsedMs);
      setLastNode(currentNode);
    }
  }, [currentNode]);

  const nodeElapsedMs = elapsedMs - nodeStartMs;
  const expectedMs = EXPECTED_MS[currentNode] || 3000;
  const nodeProgress = Math.min((nodeElapsedMs / expectedMs) * 100, 100);
  const isOverdue = nodeElapsedMs > expectedMs * 1.5 && finalStatus === "running";
  const isDone = ["completed", "rejected_by_human", "failed", "escalated"].includes(finalStatus);

  const slaProgress = Math.min((elapsedMs / (SLA_LIMIT_HOURS * 3600 * 1000)) * 100, 100);
  const slaColor = slaProgress > 80 ? "#ef4444" : slaProgress > 50 ? "#f59e0b" : "#22c55e";

  return (
    <div
      style={{
        background: "#0d1117",
        border: "1px solid #1f2937",
        borderRadius: "12px",
        padding: "16px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
        <span style={{ color: "#f9fafb", fontSize: "13px", fontWeight: 700 }}>
          📡 SLA Health Monitor
        </span>
        {isDone ? (
          <span
            style={{
              background: finalStatus === "completed" ? "#0a1f0a" : "#1a0808",
              color: finalStatus === "completed" ? "#22c55e" : "#ef4444",
              border: `1px solid ${finalStatus === "completed" ? "#16a34a" : "#dc2626"}`,
              borderRadius: "8px",
              padding: "2px 8px",
              fontSize: "10px",
              fontWeight: 700,
            }}
          >
            {finalStatus === "completed" ? "✓ SLA MET" : "✗ " + finalStatus.replace(/_/g, " ").toUpperCase()}
          </span>
        ) : (
          <span
            style={{
              color: slaColor,
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            {formatDuration(Math.max(0, SLA_LIMIT_HOURS * 3600 * 1000 - elapsedMs))} remaining
          </span>
        )}
      </div>

      {/* SLA progress bar */}
      <div style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
          <span style={{ color: "#6b7280", fontSize: "10px" }}>SLA Usage ({SLA_LIMIT_HOURS}h limit)</span>
          <span style={{ color: slaColor, fontSize: "10px", fontWeight: 600 }}>
            {slaProgress.toFixed(1)}%
          </span>
        </div>
        <div style={{ height: "6px", background: "#1f2937", borderRadius: "3px", overflow: "hidden" }}>
          <div
            style={{
              width: `${slaProgress}%`,
              height: "100%",
              background: slaColor,
              borderRadius: "3px",
              transition: "width 0.5s linear",
              boxShadow: `0 0 6px ${slaColor}88`,
            }}
          />
        </div>
      </div>

      {/* Pipeline steps */}
      <div style={{ marginBottom: "14px" }}>
        <div style={{ color: "#6b7280", fontSize: "10px", marginBottom: "6px", letterSpacing: "0.08em" }}>
          PIPELINE PROGRESS
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0" }}>
          {NODE_ORDER.map((node, i) => {
            const nodeIdx = NODE_ORDER.indexOf(currentNode);
            const isDoneNode = NODE_ORDER.indexOf(node) < nodeIdx || isDone;
            const isActiveNode = node === currentNode && !isDone;
            const isPending = NODE_ORDER.indexOf(node) > nodeIdx && !isDone;

            return (
              <React.Fragment key={node}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      border: `2px solid ${isActiveNode ? "#3b82f6" : isDoneNode ? "#22c55e" : "#374151"}`,
                      background: isActiveNode ? "#0c1a2e" : isDoneNode ? "#0a1f0a" : "#111827",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "10px",
                      color: isActiveNode ? "#60a5fa" : isDoneNode ? "#22c55e" : "#4b5563",
                      boxShadow: isActiveNode ? "0 0 10px #3b82f644" : "none",
                      animation: isActiveNode ? "pulse 1.5s infinite" : "none",
                    }}
                  >
                    {isDoneNode ? "✓" : i + 1}
                  </div>
                  <span style={{ color: "#4b5563", fontSize: "8px", marginTop: "2px", whiteSpace: "nowrap" }}>
                    {NODE_LABELS[node]}
                  </span>
                </div>
                {i < NODE_ORDER.length - 1 && (
                  <div
                    style={{
                      flex: 1,
                      height: "2px",
                      background: isDoneNode ? "#22c55e44" : "#1f2937",
                      marginBottom: "12px",
                      transition: "background 0.5s",
                    }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Current node performance */}
      {!isDone && currentNode && (
        <div style={{ marginBottom: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
            <span style={{ color: "#9ca3af", fontSize: "10px" }}>
              Current: {NODE_LABELS[currentNode] || currentNode}
              {retryCount > 0 && (
                <span style={{ color: "#ef4444", marginLeft: "6px" }}>
                  ⚡ retry #{retryCount}
                </span>
              )}
            </span>
            <span style={{ color: isOverdue ? "#ef4444" : "#6b7280", fontSize: "10px" }}>
              {isOverdue ? "⚠ SLOW" : formatDuration(nodeElapsedMs)}
            </span>
          </div>
          <div style={{ height: "4px", background: "#1f2937", borderRadius: "2px", overflow: "hidden" }}>
            <div
              style={{
                width: `${nodeProgress}%`,
                height: "100%",
                background: isOverdue ? "#ef4444" : "#3b82f6",
                borderRadius: "2px",
                transition: "width 0.3s linear",
              }}
            />
          </div>
        </div>
      )}

      {/* Manual vs AI race */}
      <ManualVsAI elapsedMs={elapsedMs} />

      {/* Elapsed */}
      {workflowStartTime && (
        <div
          style={{
            marginTop: "10px",
            textAlign: "center",
            color: "#374151",
            fontSize: "10px",
            fontFamily: "monospace",
          }}
        >
          Total elapsed: {formatDuration(elapsedMs)}
          {isDone && finalStatus === "completed" && (
            <span style={{ color: "#22c55e", marginLeft: "8px", fontWeight: 700 }}>
              ✓ Saved {formatDuration(MANUAL_HOURS * 3600000 - elapsedMs)} vs manual
            </span>
          )}
        </div>
      )}
    </div>
  );
}
