"""
P2P State Graph - The single source of truth for the entire workflow.
Every field change is an immutable audit event.
"""
from typing import TypedDict, Annotated, List, Optional, Literal
from pydantic import BaseModel, Field
from datetime import datetime
import operator
import uuid


# ─── Structured sub-models ────────────────────────────────────────────────────

class InvoiceData(BaseModel):
    vendor_name: str = ""
    vendor_id: Optional[str] = None
    invoice_number: str = ""
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    line_items: List[dict] = Field(default_factory=list)
    subtotal: float = 0.0
    tax: float = 0.0
    total_amount: float = 0.0
    currency: str = "USD"
    payment_terms: Optional[str] = None
    bank_details: Optional[dict] = None
    extraction_confidence: float = 0.0  # 0.0 - 1.0


class PolicyResult(BaseModel):
    passed: bool = False
    checks_run: List[str] = Field(default_factory=list)
    violations: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    risk_score: float = 0.0  # 0 (safe) - 1.0 (high risk)
    hitl_reason: Optional[str] = None
    approved_budget_code: Optional[str] = None


class ExecutionResult(BaseModel):
    success: bool = False
    transaction_id: Optional[str] = None
    payment_reference: Optional[str] = None
    erp_po_number: Optional[str] = None
    executed_at: Optional[str] = None
    error_message: Optional[str] = None


class CorrectionEvent(BaseModel):
    """Logged every time the AI detects and corrects its own error."""
    event_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    timestamp: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    agent: str
    error_type: str
    original_output: str
    corrected_output: str
    correction_strategy: str
    retry_number: int


class AuditEvent(BaseModel):
    """Immutable log entry — every agent thought/action/decision."""
    event_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    workflow_id: str
    sequence_number: int = 0
    timestamp: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    agent_name: str
    event_type: Literal[
        "node_enter", "node_exit", "tool_call", "tool_result",
        "llm_thought", "decision", "self_correction", "hitl_request",
        "hitl_response", "error", "state_transition"
    ]
    thought: Optional[str] = None
    tool_name: Optional[str] = None
    tool_input: Optional[dict] = None
    tool_output: Optional[str] = None
    state_delta: Optional[dict] = None
    source_citation: Optional[str] = None  # e.g. "PDF page 2, line 14" or "Row 7, col 'Amount'"
    is_self_correction: bool = False
    duration_ms: Optional[int] = None
    model_used: Optional[str] = None
    tokens_used: Optional[int] = None


# ─── Master Workflow State ─────────────────────────────────────────────────────

class P2PState(TypedDict):
    # Identity
    workflow_id: str
    created_at: str

    # Input
    input_type: Literal["invoice_pdf", "nl_request", "email", "structured_json"]
    input_raw: str
    input_filename: Optional[str]

    # Extraction layer
    extracted: Optional[dict]           # InvoiceData serialized
    extraction_confidence: float

    # Validation layer
    validation_errors: List[str]

    # Policy layer
    policy_result: Optional[dict]       # PolicyResult serialized

    # Self-correction tracking
    retry_count: int
    max_retries: int
    correction_log: List[dict]          # List[CorrectionEvent]
    last_error: Optional[str]
    last_error_agent: Optional[str]
    repair_strategy: Optional[str]      # What strategy the repair node chose

    # HITL (Human-in-the-Loop)
    hitl_required: bool
    hitl_reason: Optional[str]
    hitl_decision: Optional[str]        # "approved" | "rejected" | None
    hitl_approver: Optional[str]
    hitl_timestamp: Optional[str]

    # Execution layer
    execution_result: Optional[dict]    # ExecutionResult serialized

    # Final state
    final_status: Literal[
        "running", "waiting_hitl", "completed",
        "rejected_by_human", "failed", "escalated"
    ]
    current_node: str

    # Audit trail (append-only via operator.add)
    audit_trail: Annotated[List[dict], operator.add]
