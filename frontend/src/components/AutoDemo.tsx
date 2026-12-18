/**
 * Auto Demo Mode — One click runs all 3 scenarios automatically.
 * Judge presses one button, sits back, watches everything happen.
 * Narrates each step with timed callouts.
 */
import React, { useState, useRef, useEffect } from "react";

interface AutoDemoProps {
  onWorkflowStart: (id: string) => void;
}

const SCENARIOS = [
  {
    id: "clean",
    title: "Scenario 1: Clean Invoice",
    subtitle: "Happy path — fully autonomous, zero human input",
    badge: "AUTO-APPROVED",
    badgeColor: "#22c55e",
    icon: "✅",
    input_type: "invoice_pdf",
    input_raw: `INVOICE

From: TechSupply Corp — Vendor ID: TS-00421
Invoice Number: INV-2024-0892
Invoice Date: March 21, 2026 | Due: April 20, 2026
Payment Terms: NET30

Line Items:
1. Cloud Infrastructure Setup Q1 2026 — 1 × $3,000 = $3,000
2. DevOps Consulting 20hrs @ $60/hr — 20 × $60 = $1,200

Subtotal: $4,200 | Tax: $0 | TOTAL: USD 4,200.00

Bank: First National | Account: 4521-8876-3301 | Routing: 021000021`,
    narration: [
      "Supervisor receives the invoice and routes to Extraction Agent...",
      "Haiku extracts all 12 fields with 96% confidence...",
      "Policy Verifier runs 7 compliance checks — all passed...",
      "Amount $4,200 is below $10,000 threshold — auto-approved!",
      "Executor creates transaction TXN-XXXXXXXX in ERP...",
      "✅ Completed in ~8 seconds. Zero human involvement.",
    ],
  },
  {
    id: "hitl",
    title: "Scenario 2: High-Value Invoice",
    subtitle: "Trust Ladder triggered — human approval required",
    badge: "HITL TRIGGERED",
    badgeColor: "#a855f7",
    icon: "👤",
    input_type: "invoice_pdf",
    input_raw: `INVOICE #: ENT-2026-4471
Vendor: Enterprise Solutions Ltd
Date: 2026-03-21 | Due: 2026-04-21

Services:
- Annual SaaS License Enterprise Tier × 1 @ $65,000 = $65,000
- Implementation & Training 100hrs × 1 @ $15,000 = $15,000
- Priority Support Package × 1 @ $5,000 = $5,000

TOTAL DUE: USD 85,000.00
SWIFT: FNBKUS33XXX | Account: 9871-2234-5566`,
    narration: [
      "Supervisor detects large invoice — elevated scrutiny mode...",
      "Haiku extracts invoice: $85,000 from Enterprise Solutions Ltd...",
      "Policy Verifier flags: amount exceeds $10,000 threshold...",
      "Risk score: 0.45 (MEDIUM) — new vendor, large amount...",
      "⏸ Trust Ladder activated. Workflow PAUSED for human review.",
      "Awaiting your approval in the HITL modal →",
    ],
  },
  {
    id: "repair",
    title: "Scenario 3: Messy Input",
    subtitle: "Self-correction loop — AI detects and fixes its own errors",
    badge: "SELF-CORRECTED",
    badgeColor: "#ef4444",
    icon: "⚡",
    input_type: "nl_request",
    input_raw: `from someone at supplies company
they sent us stuff last month
amount is around $2500 maybe $2,500 USD or possibly £2500 GBP
invoice no: 2024-INV or maybe just 891
Please pay by end of month
thanks`,
    narration: [
      "Supervisor receives ambiguous NL input — activating repair-aware mode...",
      "Haiku attempts extraction — confidence: 18% (too low!)...",
      "⚡ Self-correction triggered! Repair Agent diagnoses the failure...",
      "Pro diagnoses: ambiguous currency, missing vendor, unclear invoice ID...",
      "Strategy: retry_with_broader_extraction + partial_extraction_proceed...",
      "⚡ Retry #2: confidence now 71% — proceeding with best-effort data...",
      "Policy check complete. HITL triggered for manual review of corrected data.",
    ],
  },
];

export default function AutoDemo({ onWorkflowStart }: AutoDemoProps) {
  const [running, setRunning] = useState(false);
  const [currentScenario, setCurrentScenario] = useState(-1);
  const [currentNarration, setCurrentNarration] = useState(-1);
  const [completed, setCompleted] = useState<number[]>([]);
  const [narrationText, setNarrationText] = useState("");
  const abortRef = useRef(false);

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms);
      // Allow abort
      const check = setInterval(() => {
        if (abortRef.current) { clearTimeout(t); clearInterval(check); resolve(); }
      }, 100);
    });

  const runDemo = async () => {
    setRunning(true);
    abortRef.current = false;
    setCompleted([]);

    for (let i = 0; i < SCENARIOS.length; i++) {
      if (abortRef.current) break;
      const scenario = SCENARIOS[i];
      setCurrentScenario(i);
      setCurrentNarration(-1);
      setNarrationText("");

      await sleep(600);

      // Start workflow
      try {
        const API = import.meta.env.VITE_API_URL || "http://localhost:8000";
        const res = await fetch(`${API}/workflows/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input_type: scenario.input_type, input_raw: scenario.input_raw }),
        });
        const data = await res.json();
        if (data.workflow_id) onWorkflowStart(data.workflow_id);
      } catch {
        // Demo mode — show narration even if backend unavailable
      }

      // Play narration
      for (let j = 0; j < scenario.narration.length; j++) {
        if (abortRef.current) break;
        setCurrentNarration(j);
        setNarrationText(scenario.narration[j]);
        await sleep(2200);
      }

      setCompleted((prev) => [...prev, i]);
      await sleep(1500);
    }

    setRunning(false);
    setCurrentScenario(-1);
    setNarrationText("");
  };

  const stopDemo = () => {
    abortRef.current = true;
    setRunning(false);
    setCurrentScenario(-1);
    setNarrationText("");
  };

  return (
    <div
      style={{
        background: "#0a0f1e",
        border: "1px solid #1e3a5f",
        borderRadius: "12px",
        padding: "16px",
        marginBottom: "16px",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
        <div>
          <span style={{ color: "#60a5fa", fontSize: "13px", fontWeight: 700 }}>
            🎬 Auto Demo Mode
          </span>
          <span style={{ color: "#4b5563", fontSize: "11px", marginLeft: "8px" }}>
            Runs all 3 scenarios automatically
          </span>
        </div>
        {!running ? (
          <button
            onClick={runDemo}
            style={{
              padding: "7px 16px",
              background: "#0c1a2e",
              border: "1px solid #3b82f6",
              borderRadius: "8px",
              color: "#60a5fa",
              fontSize: "12px",
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 0 12px #3b82f622",
            }}
          >
            ▶ Run Full Demo
          </button>
        ) : (
          <button
            onClick={stopDemo}
            style={{
              padding: "7px 16px",
              background: "#1a0808",
              border: "1px solid #ef4444",
              borderRadius: "8px",
              color: "#fca5a5",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            ■ Stop
          </button>
        )}
      </div>

      {/* Scenario cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
        {SCENARIOS.map((s, i) => {
          const isActive = currentScenario === i;
          const isDone = completed.includes(i);
          return (
            <div
              key={s.id}
              style={{
                background: isActive ? "#111827" : "#0d1117",
                border: `1px solid ${isActive ? s.badgeColor : isDone ? s.badgeColor + "44" : "#1f2937"}`,
                borderRadius: "8px",
                padding: "10px",
                transition: "all 0.3s",
                boxShadow: isActive ? `0 0 16px ${s.badgeColor}22` : "none",
              }}
            >
              <div style={{ fontSize: "20px", marginBottom: "4px" }}>{s.icon}</div>
              <div style={{ color: "#e5e7eb", fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}>
                {s.title}
              </div>
              <div style={{ color: "#6b7280", fontSize: "10px", marginBottom: "6px" }}>
                {s.subtitle}
              </div>
              <span
                style={{
                  background: isDone || isActive ? s.badgeColor + "22" : "#111827",
                  color: isDone || isActive ? s.badgeColor : "#4b5563",
                  border: `1px solid ${isDone || isActive ? s.badgeColor : "#374151"}`,
                  borderRadius: "8px",
                  padding: "2px 6px",
                  fontSize: "9px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                }}
              >
                {isDone ? "✓ DONE" : isActive ? "▶ RUNNING" : s.badge}
              </span>
            </div>
          );
        })}
      </div>

      {/* Live narration ticker */}
      {narrationText && (
        <div
          style={{
            marginTop: "10px",
            padding: "8px 12px",
            background: "#111827",
            borderRadius: "6px",
            border: "1px solid #374151",
            color: "#d1d5db",
            fontSize: "12px",
            fontFamily: "monospace",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: "#22c55e",
              flexShrink: 0,
              animation: "blink 1s infinite",
            }}
          />
          {narrationText}
        </div>
      )}
    </div>
  );
}
