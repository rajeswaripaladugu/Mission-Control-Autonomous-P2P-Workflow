// ─── Core Domain Types ────────────────────────────────────────────────────────

export type WorkflowStatus =
  | "running"
  | "waiting_hitl"
  | "completed"
  | "rejected_by_human"
  | "failed"
  | "escalated";

export type AgentName =
  | "supervisor"
  | "extractor"
  | "policy_verifier"
  | "hitl_gate"
  | "executor"
  | "repair"
  | "rollback";

export type EventType =
  | "node_enter"
  | "node_exit"
  | "tool_call"
  | "tool_result"
  | "llm_thought"
  | "decision"
  | "self_correction"
  | "hitl_request"
  | "hitl_response"
  | "error"
  | "state_transition";

// ─── Audit Trail ─────────────────────────────────────────────────────────────

export interface AuditEvent {
  event_id: string;
  workflow_id: string;
  sequence_number: number;
  timestamp: string;
  agent_name: AgentName;
  event_type: EventType;
  thought?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_output?: string;
  is_self_correction: boolean;
  duration_ms?: number;
  model_used?: string;
  tokens_used?: number;
}

// ─── Workflow State ───────────────────────────────────────────────────────────

export interface InvoiceData {
  vendor_name: string;
  invoice_number: string;
  invoice_date?: string;
  due_date?: string;
  total_amount: number;
  currency: string;
  payment_terms?: string;
  line_items: LineItem[];
  extraction_confidence: number;
}

export interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
  total: number;
  gl_code?: string;
}

export interface PolicyResult {
  passed: boolean;
  checks_run: string[];
  violations: PolicyViolation[];
  risk_score: number;
  hitl_required: boolean;
  hitl_reason?: string;
  reasoning?: string;
  approved_budget_code?: string;
}

export interface PolicyViolation {
  check: string;
  severity: "critical" | "warning" | "info";
  message: string;
  remediation?: string;
}

export interface ExecutionResult {
  success: boolean;
  transaction_id?: string;
  payment_reference?: string;
  erp_po_number?: string;
  executed_at?: string;
  error_message?: string;
}

export interface WorkflowState {
  workflow_id: string;
  created_at: string;
  current_node: AgentName | string;
  final_status: WorkflowStatus;
  extracted?: InvoiceData;
  policy_result?: PolicyResult;
  execution_result?: ExecutionResult;
  hitl_required: boolean;
  hitl_reason?: string;
  hitl_decision?: string;
  retry_count: number;
  audit_trail: AuditEvent[];
  self_corrections: number;
}

// ─── WebSocket Messages ───────────────────────────────────────────────────────

export interface WSMessage {
  type:
    | "state_update"
    | "hitl_required"
    | "workflow_complete"
    | "error"
    | "pong";
  workflow_id?: string;
  current_node?: string;
  final_status?: WorkflowStatus;
  retry_count?: number;
  hitl_required?: boolean;
  new_events?: AuditEvent[];
  invoice?: InvoiceData;
  reason?: string;
  risk_score?: number;
  execution_result?: ExecutionResult;
  self_corrections?: number;
  error?: string;
  timestamp?: string;
}

// ─── Graph Visualization ──────────────────────────────────────────────────────

export interface GraphNodeData {
  label: string;
  agentName: AgentName;
  status: "idle" | "active" | "completed" | "error" | "waiting";
  model?: string;
  isCurrentNode: boolean;
  selfCorrectionCount: number;
  latency?: number;   // avg ms from audit trail for this agent
}

export type NodeStatus = GraphNodeData["status"];

// ─── Dashboard Stats ──────────────────────────────────────────────────────────

export interface DashboardStats {
  total_workflows: number;
  completed: number;
  failed: number;
  waiting_hitl: number;
  avg_self_corrections: number;
  autonomy_rate: number;        // % completed without HITL
  inference_efficiency: number; // I_E ratio
}
