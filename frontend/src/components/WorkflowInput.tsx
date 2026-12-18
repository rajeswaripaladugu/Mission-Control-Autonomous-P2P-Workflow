/**
 * Workflow Input — Start new P2P workflows.
 * Supports: text/NL input, PDF upload, sample invoice demo.
 */
import React, { useState, useRef } from "react";

interface WorkflowInputProps {
  onStart: (workflowId: string) => void;
}

const SAMPLE_INVOICES = [
  {
    label: "Standard Invoice (₹3,49,980)",
    text: `INVOICE

From: TechSupply Corp
123 MG Road, Bengaluru, Karnataka 560001
Vendor ID: TS-00421
GSTIN: 29AABCT1234A1Z5

To: Acme Corp Pvt Ltd
Invoice Number: INV-2026-0892
Invoice Date: 21 March 2026
Due Date: 20 April 2026
Payment Terms: NET30
Currency: INR (Indian Rupees)

Line Items:
1. Cloud Infrastructure Setup (Q1 2026) - Qty: 1 - Unit Price: INR 2,47,500 - Total: INR 2,47,500
2. DevOps Consulting - Qty: 21 hours - Unit Price: INR 4,880/hr - Total: INR 1,02,480

Subtotal: INR 3,49,980
GST (0%): INR 0
Total Due: INR 3,49,980

Bank Details:
Bank: State Bank of India
Account: 4521-8876-3301
IFSC: SBIN0001234`,
  },
  {
    label: "High-Value Invoice (₹70,55,000) — Triggers HITL",
    text: `INVOICE #: ENT-2026-4471
Vendor: Enterprise Solutions Ltd
Date: 2026-03-21
Due: 2026-04-21
GSTIN: 27AABCE5390M1ZT

Services:
- Annual SaaS License (Enterprise Tier) x1 @ ₹53,95,000 = ₹53,95,000
- Implementation & Training (100hrs) x1 @ ₹12,45,000 = ₹12,45,000
- Priority Support Package x1 @ ₹4,15,000 = ₹4,15,000

Subtotal: ₹70,55,000.00
GST: ₹0.00
TOTAL DUE: ₹70,55,000.00 INR

Bank: HDFC Bank
Account: 9871-2234-5566
IFSC: HDFC0001234`,
  },
  {
    label: "Messy/Ambiguous Invoice — Tests Self-Correction",
    text: `From someone at supplies company
they sent us stuff last month
amount is around ₹2,00,000 maybe 2 lakhs or possibly 2,50,000
invoice no: 2024-INV or maybe just 891
Please pay by end of month
Thanks`,
  },
];

export default function WorkflowInput({ onStart }: WorkflowInputProps) {
  const [mode, setMode] = useState<"text" | "upload">("text");
  const [inputText, setInputText] = useState("");
  const [inputType, setInputType] = useState("nl_request");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

  const handleStart = async () => {
    if (!inputText.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/workflows/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input_type: inputType, input_raw: inputText }),
      });
      const data = await res.json();
      if (data.workflow_id) {
        onStart(data.workflow_id);
        setInputText("");
      } else {
        setError("Failed to start workflow");
      }
    } catch (e) {
      setError("Backend unavailable — start the server first.");
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (file: File) => {
    setLoading(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("input_type", "invoice_pdf");
    try {
      const res = await fetch(`${API}/workflows/upload`, { method: "POST", body: form });
      const data = await res.json();
      if (data.workflow_id) onStart(data.workflow_id);
      else setError("Upload failed");
    } catch {
      setError("Upload failed — backend unavailable");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        background: "#0d1117",
        borderRadius: "12px",
        border: "1px solid #1f2937",
        padding: "20px",
      }}
    >
      <div style={{ marginBottom: "16px" }}>
        <span style={{ color: "#f9fafb", fontSize: "14px", fontWeight: 700 }}>
          🚀 New P2P Workflow
        </span>
        <span style={{ color: "#4b5563", fontSize: "12px", marginLeft: "8px" }}>
          Submit an invoice for autonomous processing
        </span>
      </div>

      {/* Mode tabs */}
      <div style={{ display: "flex", gap: "8px", marginBottom: "16px" }}>
        {(["text", "upload"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            style={{
              padding: "6px 14px",
              borderRadius: "6px",
              border: "1px solid",
              borderColor: mode === m ? "#3b82f6" : "#1f2937",
              background: mode === m ? "#0c1a2e" : "transparent",
              color: mode === m ? "#60a5fa" : "#6b7280",
              fontSize: "12px",
              cursor: "pointer",
              fontWeight: mode === m ? 600 : 400,
            }}
          >
            {m === "text" ? "📝 Text / NL" : "📄 PDF Upload"}
          </button>
        ))}
      </div>

      {mode === "text" ? (
        <>
          {/* Sample invoices */}
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
            {SAMPLE_INVOICES.map((s, i) => (
              <button
                key={i}
                onClick={() => { setInputText(s.text); setInputType("invoice_pdf"); }}
                style={{
                  padding: "4px 10px",
                  borderRadius: "12px",
                  border: "1px solid #374151",
                  background: "#111827",
                  color: "#9ca3af",
                  fontSize: "10px",
                  cursor: "pointer",
                }}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div style={{ marginBottom: "10px" }}>
            <select
              value={inputType}
              onChange={(e) => setInputType(e.target.value)}
              style={{
                background: "#111827",
                border: "1px solid #374151",
                borderRadius: "6px",
                color: "#9ca3af",
                fontSize: "11px",
                padding: "4px 8px",
              }}
            >
              <option value="invoice_pdf">Invoice PDF (text)</option>
              <option value="nl_request">Natural Language Request</option>
              <option value="email">Email</option>
            </select>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Paste invoice text, or describe a procurement request in natural language..."
            style={{
              width: "100%",
              height: "140px",
              background: "#111827",
              border: "1px solid #374151",
              borderRadius: "8px",
              color: "#e5e7eb",
              fontSize: "12px",
              padding: "10px 12px",
              resize: "vertical",
              outline: "none",
              fontFamily: "monospace",
              lineHeight: "1.5",
              boxSizing: "border-box",
            }}
          />

          <button
            onClick={handleStart}
            disabled={loading || !inputText.trim()}
            style={{
              marginTop: "10px",
              width: "100%",
              padding: "12px",
              background: loading ? "#374151" : "#0c1a2e",
              border: "1px solid #3b82f6",
              borderRadius: "8px",
              color: loading ? "#6b7280" : "#60a5fa",
              fontSize: "14px",
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              boxShadow: loading ? "none" : "0 0 16px #3b82f622",
            }}
          >
            {loading ? "⏳ Starting workflow..." : "▶ Launch Autonomous Workflow"}
          </button>
        </>
      ) : (
        <div
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) handleUpload(f);
          }}
          style={{
            border: "2px dashed #374151",
            borderRadius: "8px",
            padding: "40px",
            textAlign: "center",
            cursor: "pointer",
            color: "#6b7280",
          }}
        >
          <div style={{ fontSize: "32px", marginBottom: "8px" }}>📄</div>
          <div style={{ fontSize: "14px" }}>Drop PDF here or click to browse</div>
          <div style={{ fontSize: "11px", marginTop: "4px" }}>Supports: PDF, TXT</div>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt"
            style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); }}
          />
        </div>
      )}

      {error && (
        <div
          style={{
            marginTop: "10px",
            padding: "8px 12px",
            background: "#1a0808",
            border: "1px solid #dc2626",
            borderRadius: "6px",
            color: "#fca5a5",
            fontSize: "12px",
          }}
        >
          ✗ {error}
        </div>
      )}
    </div>
  );
}
