/**
 * HITL Gate — High-visibility human approval overlay.
 * Countdown timer (5 min), pulsing urgent border, risk meter.
 * Forces the demo moment judges remember.
 */
import React, { useState, useEffect } from "react";
import { AlertTriangle, CheckCircle, XCircle, User, Clock, Shield, Loader2 } from "lucide-react";
import { InvoiceData, PolicyResult } from "../types";

interface HITLGateProps {
  isOpen: boolean;
  workflowId: string;
  invoice?: InvoiceData;
  reason?: string;
  riskScore?: number;
  policyResult?: PolicyResult;
  onDecision: (decision: "approved" | "rejected", reason?: string) => void;
}

// ─── Risk Meter ───────────────────────────────────────────────────────────────
function RiskMeter({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color = score < 0.3 ? "#22c55e" : score < 0.6 ? "#f59e0b" : "#ef4444";
  const label = score < 0.3 ? "LOW" : score < 0.6 ? "MEDIUM" : "HIGH";
  const segments = Array.from({ length: 10 }, (_, i) => i * 10);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
        <span style={{ color: "#9ca3af", fontSize: "11px" }}>Risk Score</span>
        <span style={{ color, fontSize: "12px", fontWeight: 700 }}>{label} — {pct}%</span>
      </div>
      {/* Segmented bar */}
      <div style={{ display: "flex", gap: "2px", height: "8px" }}>
        {segments.map((seg) => (
          <div key={seg} style={{
            flex: 1, borderRadius: "2px",
            background: seg < pct
              ? (seg < 30 ? "#22c55e" : seg < 60 ? "#f59e0b" : "#ef4444")
              : "#1f2937",
            boxShadow: seg < pct ? `0 0 4px ${color}66` : "none",
            transition: "background 0.3s",
          }} />
        ))}
      </div>
    </div>
  );
}

// ─── Countdown Timer ──────────────────────────────────────────────────────────
function Countdown({ seconds }: { seconds: number }) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const urgent = seconds < 60;

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: "6px",
      color: urgent ? "#ef4444" : "#f59e0b",
      animation: urgent ? "urgentPulse 1s ease-in-out infinite" : "none",
    }}>
      <Clock size={13} />
      <span style={{ fontFamily: "monospace", fontSize: "13px", fontWeight: 700 }}>
        {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
      </span>
      <span style={{ fontSize: "10px", opacity: 0.7 }}>until auto-reject</span>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function HITLGate({
  isOpen, workflowId, invoice, reason, riskScore = 0, policyResult, onDecision,
}: HITLGateProps) {
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [timeLeft, setTimeLeft] = useState(300); // 5 min

  // Countdown
  useEffect(() => {
    if (!isOpen) { setTimeLeft(300); return; }
    const t = setInterval(() => setTimeLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [isOpen]);

  if (!isOpen) return null;

  const isHighRisk = riskScore >= 0.6;

  const handleDecision = async (decision: "approved" | "rejected") => {
    setSubmitting(true);
    try {
      const API = import.meta.env.VITE_API_URL || "http://localhost:8000";
      await fetch(`${API}/workflows/${workflowId}/hitl`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          approver: "Dashboard User",
          reason: decision === "rejected" ? rejectReason : "Approved via Mission Control",
        }),
      });
      onDecision(decision, rejectReason);
    } catch (err) {
      console.error("HITL submission failed", err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      position: "fixed", inset: 0,
      background: "rgba(0,0,0,0.85)",
      display: "flex", alignItems: "center", justifyContent: "center",
      zIndex: 1000, backdropFilter: "blur(6px)",
    }}>
      <style>{`
        @keyframes hitlBorderPulse {
          0%, 100% { box-shadow: 0 0 0 0 #a855f744, 0 0 40px #a855f722; border-color: #a855f7; }
          50% { box-shadow: 0 0 0 8px #a855f700, 0 0 60px #a855f744; border-color: #c084fc; }
        }
        @keyframes urgentPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateY(-24px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      <div style={{
        background: "#0d1117",
        border: `2px solid ${isHighRisk ? "#ef4444" : "#a855f7"}`,
        borderRadius: "18px", padding: "28px",
        maxWidth: "580px", width: "92%",
        animation: "hitlBorderPulse 2.5s ease-in-out infinite, slideIn 0.3s ease",
        maxHeight: "90vh", overflowY: "auto",
      }}>

        {/* ── Header ── */}
        <div style={{ display: "flex", alignItems: "flex-start", gap: "14px", marginBottom: "20px" }}>
          <div style={{
            width: "48px", height: "48px", flexShrink: 0,
            background: isHighRisk ? "#2d0a0a" : "#2d1b4e",
            border: `2px solid ${isHighRisk ? "#ef4444" : "#a855f7"}`,
            borderRadius: "50%",
            display: "flex", alignItems: "center", justifyContent: "center",
            animation: "urgentPulse 1.5s ease-in-out infinite",
          }}>
            {isHighRisk
              ? <AlertTriangle size={22} color="#ef4444" />
              : <User size={22} color="#a855f7" />
            }
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ color: "#f9fafb", fontSize: "17px", fontWeight: 800, marginBottom: "3px" }}>
              Human Approval Required
            </div>
            <div style={{ color: isHighRisk ? "#ef4444" : "#a855f7", fontSize: "12px" }}>
              {isHighRisk ? "⚠ HIGH RISK — Requires Immediate Review" : "Trust Ladder — Level 3 Authorization"}
            </div>
          </div>
          <Countdown seconds={timeLeft} />
        </div>

        {/* ── Reason banner ── */}
        {reason && (
          <div style={{
            background: isHighRisk ? "#1a0505" : "#1a0d2e",
            border: `1px solid ${isHighRisk ? "#ef444466" : "#7c3aed"}`,
            borderRadius: "10px", padding: "12px 14px", marginBottom: "16px",
            display: "flex", gap: "10px", alignItems: "flex-start",
          }}>
            <AlertTriangle size={14} color={isHighRisk ? "#ef4444" : "#a855f7"} style={{ marginTop: "1px", flexShrink: 0 }} />
            <span style={{ color: isHighRisk ? "#fca5a5" : "#d8b4fe", fontSize: "13px" }}>{reason}</span>
          </div>
        )}

        {/* ── Invoice summary ── */}
        {invoice && (
          <div style={{ background: "#111827", borderRadius: "10px", padding: "14px", marginBottom: "16px", border: "1px solid #1f2937" }}>
            <div style={{ color: "#6b7280", fontSize: "10px", letterSpacing: "0.1em", marginBottom: "10px" }}>
              INVOICE SUMMARY
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
              {[
                ["Vendor", invoice.vendor_name],
                ["Invoice #", invoice.invoice_number],
                ["Date", invoice.invoice_date || "—"],
                ["Due", invoice.due_date || "—"],
                ["Payment Terms", invoice.payment_terms || "—"],
                ["Confidence", `${Math.round(invoice.extraction_confidence * 100)}%`],
              ].map(([label, value]) => (
                <div key={label}>
                  <div style={{ color: "#4b5563", fontSize: "9px", letterSpacing: "0.08em" }}>{label}</div>
                  <div style={{ color: "#e5e7eb", fontSize: "13px", fontWeight: 500 }}>{value}</div>
                </div>
              ))}
            </div>

            {/* Amount — hero display */}
            <div style={{
              padding: "14px", background: "#0a0f1e",
              borderRadius: "10px", textAlign: "center",
              border: `1px solid ${isHighRisk ? "#ef444444" : "#1e3a5f"}`,
            }}>
              <div style={{ color: "#6b7280", fontSize: "10px", letterSpacing: "0.1em", marginBottom: "4px" }}>TOTAL AMOUNT</div>
              <div style={{
                color: isHighRisk ? "#f87171" : "#60a5fa",
                fontSize: "32px", fontWeight: 900, letterSpacing: "-0.02em",
              }}>
                ₹{invoice.total_amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        )}

        {/* ── Risk meter ── */}
        <div style={{ marginBottom: "16px" }}>
          <RiskMeter score={riskScore} />
        </div>

        {/* ── Policy flags ── */}
        {policyResult?.violations && policyResult.violations.length > 0 && (
          <div style={{ marginBottom: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
              <Shield size={12} color="#9ca3af" />
              <span style={{ color: "#9ca3af", fontSize: "10px", letterSpacing: "0.1em" }}>POLICY FLAGS</span>
            </div>
            {policyResult.violations.map((v: any, i: number) => (
              <div key={i} style={{
                padding: "8px 12px", borderRadius: "6px", marginBottom: "4px",
                background: v.severity === "critical" ? "#1a0808" : "#1a1500",
                border: `1px solid ${v.severity === "critical" ? "#ef4444" : "#f59e0b"}`,
                fontSize: "11px",
                color: v.severity === "critical" ? "#fca5a5" : "#fcd34d",
                display: "flex", alignItems: "center", gap: "8px",
              }}>
                {v.severity === "critical"
                  ? <XCircle size={12} color="#ef4444" />
                  : <AlertTriangle size={12} color="#f59e0b" />
                }
                {typeof v === "string" ? v : v.message}
              </div>
            ))}
          </div>
        )}

        {/* ── Rejection reason ── */}
        <textarea
          placeholder="Rejection reason (optional — will be logged to audit trail)..."
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          style={{
            width: "100%", background: "#111827",
            border: "1px solid #374151", borderRadius: "8px",
            color: "#e5e7eb", fontSize: "12px",
            padding: "10px 12px", resize: "none", height: "64px",
            marginBottom: "16px", outline: "none", boxSizing: "border-box",
            fontFamily: "inherit",
          }}
        />

        {/* ── Action buttons ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <button
            onClick={() => handleDecision("rejected")}
            disabled={submitting}
            style={{
              padding: "14px", background: submitting ? "#374151" : "#1a0808",
              border: "1px solid #dc2626", borderRadius: "10px",
              color: submitting ? "#6b7280" : "#f87171",
              fontSize: "14px", fontWeight: 700, cursor: submitting ? "not-allowed" : "pointer",
              transition: "all 0.2s", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px",
            }}
          >
            {submitting ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <XCircle size={16} />}
            Reject Payment
          </button>
          <button
            onClick={() => handleDecision("approved")}
            disabled={submitting}
            style={{
              padding: "14px", background: submitting ? "#374151" : "#0a1f0a",
              border: "1px solid #16a34a", borderRadius: "10px",
              color: submitting ? "#6b7280" : "#86efac",
              fontSize: "14px", fontWeight: 700, cursor: submitting ? "not-allowed" : "pointer",
              transition: "all 0.2s",
              boxShadow: submitting ? "none" : "0 0 20px #22c55e22",
              display: "flex", alignItems: "center", justifyContent: "center", gap: "6px",
            }}
          >
            {submitting ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <CheckCircle size={16} />}
            Approve Payment
          </button>
        </div>

        <div style={{ textAlign: "center", color: "#374151", fontSize: "10px", marginTop: "14px" }}>
          Workflow: <span style={{ fontFamily: "monospace" }}>{workflowId}</span> · Decision logged immutably to PostgreSQL
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
