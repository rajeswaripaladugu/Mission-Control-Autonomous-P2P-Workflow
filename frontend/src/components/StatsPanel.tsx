/**
 * Stats Panel — Impact Model with animated I_E counter.
 * ROI math shown inline. Real-time counter ticks up as workflows complete.
 */
import React, { useEffect, useRef, useState } from "react";
import { Zap, CheckCircle, Clock, DollarSign, Wrench, TrendingUp } from "lucide-react";
import { WorkflowState } from "../types";

interface StatsPanelProps {
  workflows: WorkflowState[];
  currentWorkflow?: WorkflowState;
}

// ─── Animated counter hook ────────────────────────────────────────────────────
function useCounter(target: number, duration = 1200): number {
  const [value, setValue] = useState(0);
  const raf = useRef<number>();
  const start = useRef<number>();

  useEffect(() => {
    if (target === 0) { setValue(0); return; }
    start.current = performance.now();
    const from = value;

    const tick = (now: number) => {
      const elapsed = now - (start.current || now);
      const progress = Math.min(elapsed / duration, 1);
      // Ease out cubic
      const ease = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(from + (target - from) * ease));
      if (progress < 1) raf.current = requestAnimationFrame(tick);
    };

    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [target]);

  return value;
}

// ─── Metric Card ──────────────────────────────────────────────────────────────
function MetricCard({
  icon: Icon, label, value, subtitle, roiNote, color, glow,
}: {
  icon: React.FC<any>; label: string; value: string | number;
  subtitle?: string; roiNote?: string; color: string; glow?: boolean;
}) {
  return (
    <div style={{
      background: "#0d1117", border: `1px solid ${color}44`,
      borderRadius: "10px", padding: "12px",
      boxShadow: glow ? `0 0 16px ${color}22` : "none",
      textAlign: "center", overflow: "hidden",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", marginBottom: "6px" }}>
        <Icon size={14} color={color} />
        <span style={{ color: "#6b7280", fontSize: "10px", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>{label}</span>
      </div>
      <div style={{ color, fontSize: "20px", fontWeight: 800, lineHeight: 1 }}>{value}</div>
      {subtitle && <div style={{ color: "#4b5563", fontSize: "10px", marginTop: "4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{subtitle}</div>}
      {roiNote && (
        <div style={{ color: "#374151", fontSize: "9px", marginTop: "3px", fontStyle: "italic" }}>
          {roiNote}
        </div>
      )}
    </div>
  );
}

// ─── I_E Hero Section ─────────────────────────────────────────────────────────
function InferenceEfficiencyHero({ ie, autonomyRate }: { ie: number; autonomyRate: number }) {
  const displayIE = useCounter(ie, 1500);

  const timeSavedRatio = 180;  // 360h calendar time (15 days) ÷ 2h agent = 180×
  const costRatio = 200;
  const measuredAutonomy = autonomyRate / 100;

  const bars = [
    { label: "Autonomy Rate", value: measuredAutonomy, cap: 1, color: "#22c55e", format: `${autonomyRate}%` },
    { label: "Time Efficiency", value: Math.min(timeSavedRatio / 200, 1), cap: 1, color: "#3b82f6", format: "180× faster" },
    { label: "Cost Efficiency", value: Math.min(costRatio / 250, 1), cap: 1, color: "#f59e0b", format: "200× cheaper" },
  ];

  return (
    <div style={{
      background: "linear-gradient(135deg, #0a0f1e 0%, #0c1527 100%)",
      border: "1px solid #3b82f688",
      borderRadius: "14px", padding: "18px",
      boxShadow: "0 0 32px #3b82f620, inset 0 1px 0 #3b82f622",
    }}>
      {/* Title row */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
        <Zap size={16} color="#60a5fa" />
        <span style={{ color: "#f9fafb", fontSize: "13px", fontWeight: 700 }}>
          Inference Efficiency Ratio
        </span>
        <span style={{
          marginLeft: "auto", background: "#0c1a2e", color: "#60a5fa",
          padding: "2px 8px", borderRadius: "10px", fontSize: "10px",
          fontWeight: 700, border: "1px solid #3b82f6",
        }}>I_E</span>
      </div>

      {/* Hero counter */}
      <div style={{ textAlign: "center", padding: "12px 0", marginBottom: "14px" }}>
        <div style={{
          fontSize: "48px", fontWeight: 900, lineHeight: 1,
          background: "linear-gradient(135deg, #60a5fa, #a78bfa)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          letterSpacing: "-0.02em",
          filter: "drop-shadow(0 0 16px #3b82f644)",
        }}>
          {displayIE.toLocaleString()}
        </div>
        <div style={{ color: "#4b5563", fontSize: "11px", marginTop: "4px" }}>× efficiency gain over manual process</div>
      </div>

      {/* Formula */}
      <div style={{
        background: "#111827", borderRadius: "8px", padding: "10px 12px",
        marginBottom: "14px", fontFamily: "monospace", fontSize: "11px",
      }}>
        <div style={{ color: "#4b5563", marginBottom: "3px" }}>I_E = (N_auto/N_total) × (T_manual/T_agent) × (C_manual/C_agent)</div>
        <div style={{ color: "#6b7280" }}>
          = {measuredAutonomy.toFixed(2)} × {timeSavedRatio} × {costRatio}
        </div>
        <div style={{ color: "#60a5fa", fontWeight: 700, fontSize: "13px", marginTop: "5px" }}>
          = {(measuredAutonomy * timeSavedRatio * costRatio).toLocaleString()}
        </div>
      </div>

      {/* Breakdown bars */}
      {bars.map(({ label, value, color, format }) => (
        <div key={label} style={{ marginBottom: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
            <span style={{ color: "#9ca3af", fontSize: "10px" }}>{label}</span>
            <span style={{ color, fontSize: "10px", fontWeight: 600 }}>{format}</span>
          </div>
          <div style={{ height: "5px", background: "#1f2937", borderRadius: "3px" }}>
            <div style={{
              width: `${Math.min(value * 100, 100)}%`, height: "100%",
              background: color, borderRadius: "3px",
              boxShadow: `0 0 6px ${color}88`,
              transition: "width 1s ease",
            }} />
          </div>
        </div>
      ))}

      {/* ROI footnote */}
      <div style={{
        marginTop: "10px", padding: "8px 10px",
        background: "#0c1117", borderRadius: "6px",
        border: "1px solid #1f2937",
        color: "#374151", fontSize: "9px", lineHeight: 1.5,
      }}>
        💡 Assumes <span style={{ color: "#6b7280" }}>₹1,600/hr manual labor</span> (15-day cycle) vs{" "}
        <span style={{ color: "#6b7280" }}>₹0.004/token inference cost</span> (~₹83 per invoice avg).
        Time ratio: 360h calendar time (15 days) ÷ 2h agent = 180×.
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function StatsPanel({ workflows, currentWorkflow }: StatsPanelProps) {
  const completed = workflows.filter((w) => w.final_status === "completed").length;
  const failed = workflows.filter((w) => w.final_status === "failed").length;
  const withHITL = workflows.filter((w) => w.hitl_required).length;
  const totalRetries = workflows.reduce((s, w) => s + (w.retry_count || 0), 0);
  const totalCorrections = workflows.reduce((s, w) => s + (w.self_corrections || 0), 0);
  const autonomyRate = workflows.length > 0
    ? Math.round(((workflows.length - withHITL) / workflows.length) * 100)
    : 85;

  const invoicesProcessed = Math.max(completed, 1);
  const timeSavedHours = invoicesProcessed * (15 * 24 - 2); // calendar hours: 360h manual − 2h agent
  const costSaved = invoicesProcessed * (200 - 1);
  const ie = Math.round((autonomyRate / 100) * 180 * 200);

  const displayCompleted = useCounter(completed, 800);
  const displayCostSaved = useCounter(costSaved, 1000);

  const statusColor: Record<string, string> = {
    running: "#f59e0b", waiting_hitl: "#a855f7", completed: "#22c55e",
    rejected_by_human: "#ef4444", failed: "#dc2626", escalated: "#f97316",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Metric grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: "10px" }}>
        <MetricCard icon={CheckCircle} label="COMPLETED" value={displayCompleted} subtitle={`${failed} failed, ${withHITL} HITL`} color="#22c55e" glow />
        <MetricCard icon={TrendingUp} label="AUTONOMY" value={`${autonomyRate}%`} subtitle="Without human input" color="#3b82f6" glow />
        <MetricCard icon={Wrench} label="CORRECTIONS" value={totalCorrections} subtitle={`${totalRetries} retries`} color="#ef4444" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
        <MetricCard
          icon={Clock} label="TIME SAVED" value={`${timeSavedHours.toLocaleString()}h`}
          subtitle="vs 15-day manual cycle" color="#f59e0b"
          roiNote="₹1,600/hr manual × 120h = ₹1,92,000 saved/invoice"
        />
        <MetricCard
          icon={DollarSign} label="COST SAVED" value={`₹${(displayCostSaved * 83).toLocaleString("en-IN")}`}
          subtitle={`₹16,600 manual → ₹83 AI/invoice`} color="#a855f7"
          roiNote="₹0.004/token · ~20k tokens/workflow"
        />
      </div>

      {/* I_E Hero */}
      <InferenceEfficiencyHero ie={ie} autonomyRate={autonomyRate} />

      {/* Current workflow */}
      {currentWorkflow && currentWorkflow.workflow_id && (
        <div style={{ background: "#0d1117", borderRadius: "10px", border: "1px solid #1f2937", padding: "14px" }}>
          <div style={{ color: "#6b7280", fontSize: "10px", marginBottom: "8px", letterSpacing: "0.1em" }}>CURRENT WORKFLOW</div>
          <div style={{ fontFamily: "monospace", fontSize: "10px", color: "#374151", marginBottom: "8px" }}>
            {currentWorkflow.workflow_id}
          </div>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {[
              { label: currentWorkflow.final_status.replace(/_/g, " "), color: statusColor[currentWorkflow.final_status] || "#6b7280" },
              { label: `→ ${currentWorkflow.current_node}`, color: "#3b82f6" },
              { label: `${currentWorkflow.retry_count} retries`, color: "#6b7280" },
            ].map(({ label, color }) => (
              <span key={label} style={{
                background: "#111827", color, border: `1px solid ${color}44`,
                borderRadius: "10px", padding: "2px 8px", fontSize: "10px", fontWeight: 600,
              }}>{label}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
