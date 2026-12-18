/**
 * Live Node Graph — Visualizes the LangGraph StateGraph in real-time.
 * Animated directional edges pulse when data flows through them.
 * Active REPAIR node glows red. Hover tooltips show model + latency.
 */
import React, { useMemo, useState, useCallback } from "react";
import ReactFlow, {
  Node,
  Edge,
  Background,
  Controls,
  MiniMap,
  Position,
  MarkerType,
  EdgeProps,
  getBezierPath,
  useReactFlow,
  ReactFlowProvider,
} from "reactflow";
import "reactflow/dist/style.css";
import { AgentName, GraphNodeData } from "../types";

interface NodeGraphProps {
  currentNode: string;
  selfCorrectionCount: number;
  retryCount: number;
  finalStatus: string;
  auditTrail: Array<{ agent_name: string; is_self_correction: boolean; duration_ms?: number; model_used?: string }>;
}

const AGENT_COLORS: Record<string, { bg: string; border: string; text: string; glow: string }> = {
  supervisor:      { bg: "#1e3a5f", border: "#3b82f6", text: "#93c5fd", glow: "#3b82f6" },
  extractor:       { bg: "#1a3a2a", border: "#22c55e", text: "#86efac", glow: "#22c55e" },
  policy_verifier: { bg: "#3a2a1a", border: "#f59e0b", text: "#fcd34d", glow: "#f59e0b" },
  hitl_gate:       { bg: "#2d1b4e", border: "#a855f7", text: "#d8b4fe", glow: "#a855f7" },
  executor:        { bg: "#1a2a3a", border: "#06b6d4", text: "#67e8f9", glow: "#06b6d4" },
  repair:          { bg: "#3a1a1a", border: "#ef4444", text: "#fca5a5", glow: "#ef4444" },
  rollback:        { bg: "#2a1a1a", border: "#dc2626", text: "#f87171", glow: "#dc2626" },
};

const AGENT_MODELS: Record<string, string> = {
  supervisor:      "Gemini 2.5 Flash",
  extractor:       "Gemini 2.5 Flash",
  policy_verifier: "Gemini 3 Pro",
  hitl_gate:       "Human Gate",
  executor:        "Gemini 2.5 Flash",
  repair:          "Gemini 3 Pro",
  rollback:        "System",
};

// ─── Animated Flow Edge ───────────────────────────────────────────────────────
function AnimatedFlowEdge({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
  style = {}, markerEnd, data,
}: EdgeProps) {
  const [edgePath] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const isActive = data?.isActive;
  const isError = data?.isError;

  return (
    <>
      <path
        id={id}
        style={{
          ...style,
          stroke: isActive ? "#3b82f6" : isError ? "#ef4444" : style.stroke as string,
          strokeWidth: isActive ? 3 : 2,
          fill: "none",
          filter: isActive ? "drop-shadow(0 0 4px #3b82f688)" : "none",
        }}
        className="react-flow__edge-path"
        d={edgePath}
        markerEnd={markerEnd}
      />
      {isActive && (
        <circle r={5} fill="#60a5fa" style={{ filter: "drop-shadow(0 0 6px #3b82f6)" }}>
          <animateMotion dur="1.2s" repeatCount="indefinite" path={edgePath} />
        </circle>
      )}
    </>
  );
}

const edgeTypes = { animatedFlow: AnimatedFlowEdge };

// ─── Tooltip Component ────────────────────────────────────────────────────────
function Tooltip({ model, latency, status }: { model: string; latency?: number; status: string }) {
  return (
    <div style={{
      position: "absolute",
      bottom: "calc(100% + 8px)",
      left: "50%",
      transform: "translateX(-50%)",
      background: "#111827",
      border: "1px solid #374151",
      borderRadius: "8px",
      padding: "8px 12px",
      minWidth: "160px",
      zIndex: 999,
      boxShadow: "0 4px 20px rgba(0,0,0,0.6)",
      pointerEvents: "none",
    }}>
      <div style={{ color: "#9ca3af", fontSize: "9px", letterSpacing: "0.1em", marginBottom: "6px" }}>TSM INFO</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
          <span style={{ color: "#6b7280", fontSize: "10px" }}>Model</span>
          <span style={{ color: "#60a5fa", fontSize: "10px", fontWeight: 600 }}>{model}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
          <span style={{ color: "#6b7280", fontSize: "10px" }}>Latency</span>
          <span style={{ color: "#fcd34d", fontSize: "10px", fontWeight: 600 }}>
            {latency != null ? `${latency}ms` : "—"}
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
          <span style={{ color: "#6b7280", fontSize: "10px" }}>Status</span>
          <span style={{
            color: status === "active" ? "#22c55e" : status === "error" ? "#ef4444" : "#4b5563",
            fontSize: "10px", fontWeight: 600
          }}>{status.toUpperCase()}</span>
        </div>
      </div>
      {/* Arrow */}
      <div style={{
        position: "absolute", bottom: "-5px", left: "50%", transform: "translateX(-50%)",
        width: 0, height: 0,
        borderLeft: "5px solid transparent", borderRight: "5px solid transparent",
        borderTop: "5px solid #374151",
      }} />
    </div>
  );
}

// ─── Custom Node Component ────────────────────────────────────────────────────
function AgentNode({ data }: { data: GraphNodeData & { latency?: number } }) {
  const [hovered, setHovered] = useState(false);
  const colors = AGENT_COLORS[data.agentName] || AGENT_COLORS.supervisor;
  const isActive = data.isCurrentNode;
  const isRepair = data.agentName === "repair" && isActive;
  const hasSelfCorrections = data.selfCorrectionCount > 0;

  const borderColor = isRepair ? "#ef4444" : isActive ? "#fff" : colors.border;
  const glowColor = isRepair ? "#ef4444" : colors.glow;

  return (
    <div
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ position: "relative" }}
    >
      {hovered && (
        <Tooltip
          model={data.model || AGENT_MODELS[data.agentName] || "—"}
          latency={data.latency}
          status={data.status}
        />
      )}
      <div
        style={{
          background: colors.bg,
          border: `2px solid ${borderColor}`,
          borderRadius: "12px",
          padding: "12px 16px",
          minWidth: "160px",
          boxShadow: isActive
            ? `0 0 20px ${glowColor}99, 0 0 40px ${glowColor}44`
            : `0 0 8px ${colors.border}33`,
          transition: "all 0.3s ease",
          animation: isRepair
            ? "repairGlow 1s ease-in-out infinite"
            : isActive
            ? "activeGlow 1.5s ease-in-out infinite"
            : "none",
          cursor: "default",
        }}
      >
        {/* Status dot */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
          <span style={{ color: colors.text, fontSize: "11px", fontWeight: 600, letterSpacing: "0.05em" }}>
            {data.agentName.replace(/_/g, " ").toUpperCase()}
          </span>
          <div style={{
            width: "8px", height: "8px", borderRadius: "50%",
            background: isActive ? "#22c55e" : data.status === "completed" ? "#3b82f6"
              : data.status === "error" ? "#ef4444" : data.status === "waiting" ? "#f59e0b" : "#4b5563",
            boxShadow: isActive ? `0 0 6px #22c55e` : "none",
          }} />
        </div>

        {/* Model badge */}
        <div style={{ fontSize: "10px", color: "#6b7280", marginBottom: "2px" }}>
          🤖 {data.model || AGENT_MODELS[data.agentName] || "—"}
        </div>

        {/* Latency if active */}
        {isActive && data.latency != null && (
          <div style={{ fontSize: "10px", color: "#fcd34d" }}>⏱ {data.latency}ms</div>
        )}

        {/* HITL badge */}
        {data.status === "waiting" && (
          <div style={{ fontSize: "10px", color: "#f59e0b", marginTop: "4px" }}>⏳ Awaiting Human</div>
        )}
      </div>

      {/* Self-correction badge */}
      {hasSelfCorrections && (
        <div style={{
          position: "absolute", top: "-10px", right: "-10px",
          background: "#ef4444", color: "#fff",
          borderRadius: "12px", fontSize: "10px", fontWeight: 700,
          padding: "2px 6px", border: "1px solid #dc2626",
          boxShadow: "0 0 8px #ef444488",
          animation: "repairBadge 2s ease-in-out infinite",
        }}>
          ⚡ {data.selfCorrectionCount}x
        </div>
      )}
    </div>
  );
}

const nodeTypes = { agentNode: AgentNode };

// ─── Main Graph ───────────────────────────────────────────────────────────────
function GraphInner({ currentNode, selfCorrectionCount, retryCount, finalStatus, auditTrail }: NodeGraphProps) {
  // Per-agent self-correction counts and latencies
  const agentStats = useMemo(() => {
    const corrections: Record<string, number> = {};
    const latencies: Record<string, number[]> = {};
    auditTrail.forEach((e) => {
      if (e.is_self_correction) corrections[e.agent_name] = (corrections[e.agent_name] || 0) + 1;
      if (e.duration_ms) {
        if (!latencies[e.agent_name]) latencies[e.agent_name] = [];
        latencies[e.agent_name].push(e.duration_ms);
      }
    });
    const avgLatency: Record<string, number> = {};
    Object.entries(latencies).forEach(([k, vals]) => {
      avgLatency[k] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    });
    return { corrections, avgLatency };
  }, [auditTrail]);

  const makeNode = (id: AgentName, x: number, y: number): Node<GraphNodeData> => ({
    id,
    type: "agentNode",
    position: { x, y },
    data: {
      label: id,
      agentName: id,
      status: currentNode === id ? "active"
        : agentStats.corrections[id] ? "error" : "idle",
      model: AGENT_MODELS[id],
      isCurrentNode: currentNode === id,
      selfCorrectionCount: agentStats.corrections[id] || 0,
      latency: agentStats.avgLatency[id],
    } as any,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
  });

  const nodes: Node[] = [
    makeNode("supervisor",      20,  120),
    makeNode("extractor",       240, 50),
    makeNode("policy_verifier", 460, 50),
    makeNode("hitl_gate",       680, 120),
    makeNode("executor",        900, 120),
    makeNode("repair",          460, 220),
    makeNode("rollback",        900, 220),
  ];

  // Determine which edge to animate based on current node
  const activeEdgeMap: Record<string, string[]> = {
    extractor:       ["sup→ext"],
    policy_verifier: ["ext→pol"],
    hitl_gate:       ["pol→hitl"],
    executor:        ["hitl→exec", "pol→exec"],
    repair:          ["ext→rep", "pol→rep"],
    rollback:        ["exec→roll"],
  };
  const activeEdgeIds = new Set(activeEdgeMap[currentNode] || []);

  const makeEdge = (
    id: string, source: string, target: string,
    label: string, labelColor: string,
    isError = false, type = "animatedFlow"
  ): Edge => ({
    id, source, target, type,
    label,
    labelStyle: { fill: labelColor, fontSize: 10 },
    style: {
      stroke: isError ? "#ef4444" : "#374151",
      strokeWidth: activeEdgeIds.has(id) ? 2.5 : 2,
      strokeDasharray: isError ? "5,3" : undefined,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: activeEdgeIds.has(id) ? "#3b82f6" : isError ? "#ef4444" : "#374151",
    },
    animated: false, // we handle animation in AnimatedFlowEdge
    data: { isActive: activeEdgeIds.has(id), isError },
  });

  const edges: Edge[] = [
    makeEdge("sup→ext",   "supervisor",      "extractor",       "",             "#6b7280"),
    makeEdge("ext→pol",   "extractor",       "policy_verifier", "✓ extracted",  "#86efac"),
    makeEdge("ext→rep",   "extractor",       "repair",          "✗ failed",     "#fca5a5", true),
    makeEdge("rep→ext",   "repair",          "extractor",       "retry",        "#fcd34d", true),
    makeEdge("pol→hitl",  "policy_verifier", "hitl_gate",       "high value",   "#d8b4fe"),
    makeEdge("pol→exec",  "policy_verifier", "executor",        "auto-approve", "#67e8f9"),
    makeEdge("pol→rep",   "policy_verifier", "repair",          "violation",    "#fca5a5", true),
    makeEdge("hitl→exec", "hitl_gate",       "executor",        "approved",     "#86efac"),
    makeEdge("exec→roll", "executor",        "rollback",        "exec failed",  "#fca5a5", true),
  ];

  return (
    <div style={{ width: "100%", height: "320px", background: "#0a0f1e", borderRadius: "12px", border: "1px solid #1f2937", overflow: "hidden", position: "relative" }}>
      <style>{`
        @keyframes activeGlow {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.88; transform: scale(1.02); }
        }
        @keyframes repairGlow {
          0%, 100% { box-shadow: 0 0 16px #ef444499, 0 0 32px #ef444444; border-color: #ef4444; }
          50% { box-shadow: 0 0 28px #ef4444cc, 0 0 56px #ef444466; border-color: #fca5a5; }
        }
        @keyframes repairBadge {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.15); }
        }
      `}</style>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
        panOnDrag={false}
        zoomOnScroll={false}
        nodesDraggable={false}
      >
        <Background color="#1f2937" gap={20} />
        <Controls style={{ background: "#111827", border: "1px solid #374151" }} showInteractive={false} />
      </ReactFlow>

      {/* Legend */}
      <div style={{ position: "absolute", bottom: "8px", left: "8px", display: "flex", gap: "12px", fontSize: "10px", color: "#6b7280", background: "#0a0f1ecc", padding: "4px 8px", borderRadius: "6px" }}>
        <span style={{ color: "#22c55e" }}>● Active</span>
        <span style={{ color: "#ef4444" }}>⚡ Correcting</span>
        <span style={{ color: "#f59e0b" }}>⏳ HITL</span>
        {retryCount > 0 && <span style={{ color: "#ef4444" }}>🔄 {retryCount} retries</span>}
      </div>
    </div>
  );
}

export default function NodeGraph(props: NodeGraphProps) {
  return (
    <ReactFlowProvider>
      <GraphInner {...props} />
    </ReactFlowProvider>
  );
}
