/**
 * Mission Control Dashboard — ET AI Hackathon 2026
 * Autonomous P2P (Procurement-to-Payment) System
 *
 * Layout:
 * ┌─────────────────────────────────────────────────────────────┐
 * │  HEADER: Logo + Live connection status + Workflow selector  │
 * ├──────────────────────┬──────────────────────────────────────┤
 * │  LEFT PANEL          │  RIGHT PANEL                        │
 * │  • WorkflowInput     │  • NodeGraph (Live LangGraph viz)   │
 * │  • StatsPanel        │  • ReasoningFeed                    │
 * ├──────────────────────┴──────────────────────────────────────┤
 * │  BOTTOM: DecisionTrail (full audit log)                     │
 * └─────────────────────────────────────────────────────────────┘
 */
import React, { useState, useEffect, useCallback } from "react";
import { WorkflowState, AuditEvent, WSMessage } from "./types";
import { useWebSocket } from "./hooks/useWebSocket";
import NodeGraph from "./components/NodeGraph";
import ReasoningFeed from "./components/ReasoningFeed";
import HITLGate from "./components/HITLGate";
import DecisionTrail from "./components/DecisionTrail";
import WorkflowInput from "./components/WorkflowInput";
import StatsPanel from "./components/StatsPanel";

const EMPTY_WORKFLOW: WorkflowState = {
  workflow_id: "",
  created_at: "",
  current_node: "supervisor",
  final_status: "running",
  hitl_required: false,
  retry_count: 0,
  audit_trail: [],
  self_corrections: 0,
};

export default function App() {
  const [activeWorkflowId, setActiveWorkflowId] = useState<string>("");
  const activeWorkflowIdRef = React.useRef<string>("");
  const [workflowState, setWorkflowState] = useState<WorkflowState>(EMPTY_WORKFLOW);
  const [allWorkflows, setAllWorkflows] = useState<WorkflowState[]>([]);
  const [showHITL, setShowHITL] = useState(false);
  const [hitlData, setHitlData] = useState<{ reason?: string; invoice?: any; riskScore?: number } | null>(null);
  const [activeTab, setActiveTab] = useState<"graph" | "trail">("graph");

  const handleWSMessage = useCallback((msg: WSMessage) => {
    switch (msg.type) {
      case "state_update": {
        setWorkflowState((prev) => ({
          ...prev,
          current_node: msg.current_node || prev.current_node,
          final_status: msg.final_status || prev.final_status,
          retry_count: msg.retry_count ?? prev.retry_count,
          hitl_required: msg.hitl_required ?? prev.hitl_required,
          audit_trail: [...prev.audit_trail, ...(msg.new_events || [])],
        }));
        break;
      }
      case "hitl_required": {
        setHitlData({
          reason: msg.reason,
          invoice: msg.invoice,
          riskScore: msg.risk_score,
        });
        setShowHITL(true);
        setWorkflowState((prev) => ({ ...prev, final_status: "waiting_hitl" }));
        break;
      }
      case "workflow_complete": {
        setWorkflowState((prev) => ({
          ...prev,
          final_status: msg.final_status || "completed",
          execution_result: msg.execution_result || prev.execution_result,
          self_corrections: msg.self_corrections || prev.self_corrections,
        }));
        // Only close HITL if workflow truly completed (not waiting for human)
        if (msg.final_status !== "waiting_hitl") {
          setShowHITL(false);
        }
        // Refresh workflow list
        fetchWorkflows();
        break;
      }
      case "error": {
        console.error("Workflow error:", msg.error);
        break;
      }
    }
  }, []);

  const { connected } = useWebSocket({
    workflowId: activeWorkflowId || "__disabled__",
    onMessage: handleWSMessage,
    enabled: !!activeWorkflowId,
  });

  const fetchWorkflows = async () => {
    try {
      const API = import.meta.env.VITE_API_URL || "http://localhost:8000";
      const res = await fetch(`${API}/workflows`);
      const data = await res.json();
      setAllWorkflows(data.workflows || []);
      // Fallback: show HITL popup if active workflow needs it but popup isn't showing
      const currentId = activeWorkflowIdRef.current;
      if (currentId) {
        const active = (data.workflows || []).find((w: any) => w.id === currentId);
        if (active?.hitl_required && active?.status !== "done") {
          setShowHITL(true);
        }
      }
    } catch {
      // Backend might not be running in demo
    }
  };

  useEffect(() => {
    fetchWorkflows();
    const interval = setInterval(fetchWorkflows, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleWorkflowStart = (workflowId: string) => {
    setActiveWorkflowId(workflowId);
    activeWorkflowIdRef.current = workflowId;
    setWorkflowState({
      ...EMPTY_WORKFLOW,
      workflow_id: workflowId,
      created_at: new Date().toISOString(),
    });
    setShowHITL(false);
    setActiveTab("graph");
  };

  const handleHITLDecision = (decision: "approved" | "rejected") => {
    setShowHITL(false);
    setWorkflowState((prev) => ({
      ...prev,
      hitl_decision: decision,
      final_status: "running",
    }));
  };

  const statusColor: Record<string, string> = {
    running:            "#f59e0b",
    waiting_hitl:       "#a855f7",
    completed:          "#22c55e",
    rejected_by_human:  "#ef4444",
    failed:             "#dc2626",
    escalated:          "#f97316",
  };

  const selfCorrections = workflowState.audit_trail.filter(
    (e) => e.is_self_correction
  ).length;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#060b14",
        color: "#f9fafb",
        fontFamily: "'Inter', 'SF Pro', system-ui, sans-serif",
      }}
    >
      {/* ─── HEADER ──────────────────────────────────────────────────────── */}
      <header
        style={{
          padding: "12px 24px",
          borderBottom: "1px solid #1f2937",
          display: "flex",
          alignItems: "center",
          gap: "16px",
          background: "#0a0f1e",
          position: "sticky",
          top: 0,
          zIndex: 100,
        }}
      >
        {/* Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              width: "32px",
              height: "32px",
              background: "linear-gradient(135deg, #3b82f6, #a855f7)",
              borderRadius: "8px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "16px",
            }}
          >
            ⚡
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: "15px", letterSpacing: "-0.02em" }}>
              Mission Control
            </div>
            <div style={{ color: "#4b5563", fontSize: "10px" }}>
              P2P Autonomous Workflow · ET AI Hackathon 2026
            </div>
          </div>
        </div>

        {/* Active workflow status */}
        {activeWorkflowId && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "6px 12px",
              background: "#111827",
              borderRadius: "8px",
              border: "1px solid #1f2937",
            }}
          >
            <div
              style={{
                width: "6px",
                height: "6px",
                borderRadius: "50%",
                background: statusColor[workflowState.final_status] || "#6b7280",
                boxShadow: `0 0 6px ${statusColor[workflowState.final_status] || "#6b7280"}`,
                animation: workflowState.final_status === "running" ? "blink 1s infinite" : "none",
              }}
            />
            <span style={{ color: "#9ca3af", fontSize: "12px" }}>
              {activeWorkflowId.slice(0, 8)}
            </span>
            <span
              style={{
                color: statusColor[workflowState.final_status] || "#6b7280",
                fontSize: "12px",
                fontWeight: 600,
                textTransform: "uppercase",
              }}
            >
              {workflowState.final_status.replace(/_/g, " ")}
            </span>
          </div>
        )}

        {/* Self-correction badge */}
        {selfCorrections > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              background: "#1a0808",
              border: "1px solid #ef4444",
              borderRadius: "12px",
              color: "#fca5a5",
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            ⚡ {selfCorrections} Self-Correction{selfCorrections !== 1 ? "s" : ""}
          </div>
        )}

        {/* Connection status */}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px" }}>
          <div
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: activeWorkflowId && connected ? "#22c55e" : "#4b5563",
            }}
          />
          <span style={{ color: "#4b5563", fontSize: "11px" }}>
            {activeWorkflowId ? (connected ? "Live" : "Connecting...") : "Idle"}
          </span>
        </div>
      </header>

      {/* ─── MAIN CONTENT ────────────────────────────────────────────────── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "320px 1fr",
          gap: "16px",
          padding: "16px 24px",
          maxWidth: "1600px",
          margin: "0 auto",
        }}
      >
        {/* LEFT PANEL */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <WorkflowInput onStart={handleWorkflowStart} />
          <StatsPanel
            workflows={allWorkflows as any}
            currentWorkflow={activeWorkflowId ? workflowState : undefined}
          />
        </div>

        {/* RIGHT PANEL */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Tab bar */}
          <div style={{ display: "flex", gap: "8px" }}>
            {(["graph", "trail"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                style={{
                  padding: "6px 16px",
                  borderRadius: "6px",
                  border: "1px solid",
                  borderColor: activeTab === tab ? "#3b82f6" : "#1f2937",
                  background: activeTab === tab ? "#0c1a2e" : "transparent",
                  color: activeTab === tab ? "#60a5fa" : "#6b7280",
                  fontSize: "12px",
                  cursor: "pointer",
                  fontWeight: activeTab === tab ? 600 : 400,
                }}
              >
                {tab === "graph" ? "🕸 Live Graph" : "📋 Decision Trail"}
              </button>
            ))}
          </div>

          {activeTab === "graph" ? (
            <>
              {/* Node Graph */}
              <div style={{ position: "relative" }}>
                <NodeGraph
                  currentNode={workflowState.current_node}
                  selfCorrectionCount={selfCorrections}
                  retryCount={workflowState.retry_count}
                  finalStatus={workflowState.final_status}
                  auditTrail={workflowState.audit_trail}
                />
              </div>

              {/* Reasoning Feed */}
              <div style={{ height: "400px" }}>
                <ReasoningFeed events={workflowState.audit_trail} />
              </div>
            </>
          ) : (
            <div style={{ height: "740px" }}>
              <DecisionTrail
                events={workflowState.audit_trail}
                workflowId={workflowState.workflow_id}
              />
            </div>
          )}
        </div>
      </div>

      {/* ─── HITL MODAL ──────────────────────────────────────────────────── */}
      <HITLGate
        isOpen={showHITL}
        workflowId={activeWorkflowId}
        invoice={hitlData?.invoice}
        reason={hitlData?.reason}
        riskScore={hitlData?.riskScore}
        policyResult={workflowState.policy_result as any}
        onDecision={handleHITLDecision}
      />

      <style>{`
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #060b14; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: #0d1117; }
        ::-webkit-scrollbar-thumb { background: #1f2937; border-radius: 3px; }
        ::-webkit-scrollbar-thumb:hover { background: #374151; }
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
      `}</style>
    </div>
  );
}
