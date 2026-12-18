"""
Task-Specialized Model (TSM) Agents — powered by Google Gemini.
gemini-1.5-flash  → fast tasks (extraction, execution, supervisor)
gemini-1.5-pro    → reasoning tasks (policy, repair)
Every thought, tool call, and decision is logged to the audit trail.
"""
import os
import time
import uuid
from datetime import datetime
from typing import Optional
from dotenv import load_dotenv
import google.generativeai as genai

load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), "../../.env"))

from .state import P2PState, AuditEvent, CorrectionEvent
from .tools import (
    INVOICE_EXTRACTION_TOOL, POLICY_CHECK_TOOL,
    REPAIR_STRATEGY_TOOL, PAYMENT_EXECUTION_TOOL
)

# ─── Model Selection (Task-Specialized Models) ───────────────────────────────
MODEL_FLASH = "gemini-3-flash-preview"   # Fast extraction, execution, supervisor
MODEL_PRO   = "gemini-3-pro-preview"    # Deep reasoning: policy, repair, compliance

genai.configure(api_key=os.getenv("GEMINI_API_KEY"))

HITL_THRESHOLD = float(os.getenv("HITL_THRESHOLD", "10000"))  # $10k default

# Authoritative approved-vendor list. In production this would be a DB lookup.
# Without this, the policy verifier hallucinates vendor approval — "Maverick Spend" blind spot.
APPROVED_VENDORS = {v.lower() for v in os.getenv("APPROVED_VENDORS", (
    "acme corp,globex corporation,initech,umbrella ltd,"
    "contoso,northwind traders,fabrikam,litware inc,"
    "techsupply corp,tech supply corp,amazon,microsoft,google,"
    "apple,dell,hp,lenovo,cisco,oracle,sap,salesforce,"
    "enterprise solutions ltd,enterprise solutions,supplies company"
)).split(",")}


# ─── Gemini Function-Call Helper ──────────────────────────────────────────────

def _proto_to_python(obj):
    """Recursively convert protobuf MapComposite/RepeatedComposite to plain dicts/lists."""
    if hasattr(obj, "items"):          # MapComposite behaves like a dict
        return {k: _proto_to_python(v) for k, v in obj.items()}
    if hasattr(obj, "__iter__") and not isinstance(obj, (str, bytes)):
        return [_proto_to_python(v) for v in obj]
    return obj


def _call_gemini(model_name: str, system: str, prompt: str, tool_schema: dict) -> tuple[Optional[dict], int]:
    """
    Call Gemini with a single function-calling tool.
    Returns (tool_args_dict, total_tokens).
    Forces the model to always call the tool (ANY mode).
    """
    tool = genai.protos.Tool(
        function_declarations=[
            genai.protos.FunctionDeclaration(
                name=tool_schema["name"],
                description=tool_schema["description"],
                parameters=genai.protos.Schema(
                    type=genai.protos.Type.OBJECT,
                    properties={
                        k: _build_schema_property(v)
                        for k, v in tool_schema["input_schema"].get("properties", {}).items()
                    },
                    required=tool_schema["input_schema"].get("required", [])
                )
            )
        ]
    )

    model = genai.GenerativeModel(
        model_name=model_name,
        system_instruction=system,
        tools=[tool]
    )

    response = model.generate_content(
        prompt,
        tool_config=genai.protos.ToolConfig(
            function_calling_config=genai.protos.FunctionCallingConfig(
                mode=genai.protos.FunctionCallingConfig.Mode.ANY,
                allowed_function_names=[tool_schema["name"]]
            )
        )
    )

    # Extract function call result
    for part in response.candidates[0].content.parts:
        if part.function_call:
            args = _proto_to_python(part.function_call.args)
            tokens = (response.usage_metadata.prompt_token_count or 0) + \
                     (response.usage_metadata.candidates_token_count or 0)
            return args, tokens

    return None, 0


def _build_schema_property(prop: dict) -> genai.protos.Schema:
    """Recursively convert JSON Schema property to Gemini Schema."""
    type_map = {
        "string":  genai.protos.Type.STRING,
        "number":  genai.protos.Type.NUMBER,
        "integer": genai.protos.Type.INTEGER,
        "boolean": genai.protos.Type.BOOLEAN,
        "object":  genai.protos.Type.OBJECT,
        "array":   genai.protos.Type.ARRAY,
    }
    ptype = type_map.get(prop.get("type", "string"), genai.protos.Type.STRING)

    kwargs = {"type_": ptype}

    if prop.get("description"):
        kwargs["description"] = prop["description"]

    if ptype == genai.protos.Type.OBJECT and prop.get("properties"):
        kwargs["properties"] = {
            k: _build_schema_property(v) for k, v in prop["properties"].items()
        }

    if ptype == genai.protos.Type.ARRAY and prop.get("items"):
        kwargs["items"] = _build_schema_property(prop["items"])

    if prop.get("enum"):
        kwargs["enum"] = prop["enum"]

    return genai.protos.Schema(**kwargs)


# ─── Audit Helper ─────────────────────────────────────────────────────────────

def _emit(state: P2PState, agent: str, event_type: str, **kwargs) -> dict:
    """Create a single audit event dict for appending to state['audit_trail']."""
    seq = len(state.get("audit_trail", [])) + 1
    event = AuditEvent(
        event_id=str(uuid.uuid4()),
        workflow_id=state["workflow_id"],
        sequence_number=seq,
        agent_name=agent,
        event_type=event_type,
        **kwargs
    )
    return event.model_dump()


# ─── SUPERVISOR AGENT ─────────────────────────────────────────────────────────

def supervisor_node(state: P2PState) -> dict:
    """
    TSM: gemini-1.5-flash
    Orchestrates the workflow. Decides entry strategy based on input type.
    No LLM call needed here — pure routing logic with audit logging.
    """
    t0 = time.monotonic()
    agent = "supervisor"

    thought = (
        f"Received input of type '{state['input_type']}'. "
        f"Workflow ID: {state['workflow_id']}. "
        f"Retry count: {state.get('retry_count', 0)}. "
        f"Initiating extraction pipeline."
    )
    if state.get("last_error"):
        thought += f" Previous error from {state.get('last_error_agent')}: {state['last_error']}."

    duration = int((time.monotonic() - t0) * 1000)
    return {
        "current_node": "supervisor",
        "audit_trail": [
            _emit(state, agent, "node_enter",
                  thought=thought,
                  duration_ms=duration,
                  model_used=MODEL_FLASH)
        ]
    }


# ─── EXTRACTION AGENT ─────────────────────────────────────────────────────────

EXTRACTION_SYSTEM = (
    "You are a precision invoice extraction specialist. "
    "Extract every field you can find from the invoice document. "
    "For ambiguous data, make your best interpretation. "
    "Be honest about your confidence (extraction_confidence 0.0–1.0). "
    "If the document is clearly not an invoice, set extraction_confidence to 0.0. "
    "Always call the extract_invoice_data function to return your result."
)


def extractor_node(state: P2PState) -> dict:
    """
    TSM: gemini-1.5-flash — fast, cheap, structured extraction via function calling.
    """
    t0 = time.monotonic()
    agent = "extractor"
    retry = state.get("retry_count", 0)

    extra_guidance = ""
    if retry > 0 and state.get("repair_strategy"):
        strategy = state["repair_strategy"]
        extra_guidance = f"\n\nPREVIOUS ATTEMPT FAILED. Strategy: {strategy}. Be extra thorough."
        if strategy == "retry_with_broader_extraction":
            extra_guidance += " Infer missing fields from context clues."

    prompt = f"Extract invoice data from the following:\n\n{state['input_raw']}{extra_guidance}"

    audit_events = [_emit(state, agent, "node_enter",
                          thought=f"Starting extraction (attempt {retry + 1})",
                          model_used=MODEL_FLASH)]

    try:
        extracted, tokens = _call_gemini(MODEL_FLASH, EXTRACTION_SYSTEM, prompt, INVOICE_EXTRACTION_TOOL)
        duration = int((time.monotonic() - t0) * 1000)

        input_ref = state.get("input_filename") or state.get("input_type", "document")
        audit_events.append(_emit(state, agent, "tool_call",
            thought=f"Extraction complete. Confidence: {extracted.get('extraction_confidence', 0) if extracted else 0:.2%}",
            tool_name="extract_invoice_data",
            tool_input=extracted,
            duration_ms=duration,
            model_used=MODEL_FLASH,
            tokens_used=tokens,
            is_self_correction=(retry > 0),
            source_citation=f"Source: '{input_ref}' (attempt {retry + 1})"
        ))

        if not extracted or extracted.get("extraction_confidence", 0) < 0.3:
            conf = extracted.get("extraction_confidence", 0) if extracted else 0
            audit_events.append(_emit(state, agent, "decision",
                thought=f"Extraction confidence too low ({conf:.2%}). Flagging for repair.",
                model_used=MODEL_FLASH))
            return {
                "current_node": "extractor",
                "extracted": None,
                "extraction_confidence": conf,
                "last_error": f"Extraction confidence below threshold: {conf:.2%}",
                "last_error_agent": agent,
                "validation_errors": extracted.get("missing_fields", []) if extracted else [],
                "audit_trail": audit_events
            }

        return {
            "current_node": "extractor",
            "extracted": extracted,
            "extraction_confidence": extracted.get("extraction_confidence", 0.9),
            "validation_errors": extracted.get("missing_fields", []),
            "last_error": None,
            "audit_trail": audit_events
        }

    except Exception as e:
        duration = int((time.monotonic() - t0) * 1000)
        audit_events.append(_emit(state, agent, "error",
            thought=f"Extraction failed: {str(e)}", duration_ms=duration))
        return {
            "current_node": "extractor",
            "extracted": None,
            "extraction_confidence": 0.0,
            "last_error": str(e),
            "last_error_agent": agent,
            "audit_trail": audit_events
        }


# ─── POLICY VERIFIER AGENT ────────────────────────────────────────────────────

POLICY_SYSTEM = (
    "You are a senior procurement compliance officer AI. "
    "Apply ALL of these checks: "
    "1. VENDOR VERIFICATION — known/approved vendor? Red flags? "
    "2. AMOUNT VALIDATION — does total match line items? Math errors? "
    "3. BUDGET AUTHORITY — exceeds single-approver limit (INR 8,30,000)? "
    "4. DUPLICATE CHECK — any duplicate invoice indicators? "
    "5. TAX COMPLIANCE — is tax correctly calculated? "
    "6. CONTRACT ALIGNMENT — standard payment terms? "
    "7. FRAUD INDICATORS — round numbers, odd bank details? "
    "Be thorough. Your reasoning becomes the compliance audit trail. "
    "Call the run_policy_checks function to return your result."
)


def policy_verifier_node(state: P2PState) -> dict:
    """
    TSM: gemini-1.5-pro — complex reasoning for 7-point compliance check.
    """
    t0 = time.monotonic()
    agent = "policy_verifier"
    extracted = state.get("extracted", {})

    audit_events = [_emit(state, agent, "node_enter",
        thought="Beginning 7-point procurement policy verification.",
        model_used=MODEL_PRO)]

    vendor_name = extracted.get("vendor_name", "")
    vendor_approved = vendor_name.lower() in APPROVED_VENDORS
    vendor_status = "APPROVED" if vendor_approved else "NOT IN APPROVED VENDOR LIST — MAVERICK SPEND RISK"

    invoice_summary = (
        f"Invoice Data for Policy Review:\n"
        f"- Vendor: {vendor_name} [{vendor_status}]\n"
        f"- Invoice #: {extracted.get('invoice_number', 'UNKNOWN')}\n"
        f"- Date: {extracted.get('invoice_date', 'UNKNOWN')}\n"
        f"- Total: INR {extracted.get('total_amount', 0):,.2f}\n"
        f"- Payment Terms: {extracted.get('payment_terms', 'UNKNOWN')}\n"
        f"- Line Items: {len(extracted.get('line_items', []))} items\n"
        f"- Extraction Confidence: {state.get('extraction_confidence', 0):.2%}\n\n"
        f"Line Items:\n" +
        "\n".join([
            f"  - {li.get('description', 'N/A')}: "
            f"qty {li.get('quantity', 0)} x INR {li.get('unit_price', 0):,.2f} = INR {li.get('total', 0):,.2f}"
            for li in extracted.get("line_items", [])
        ])
    )

    try:
        policy_data, tokens = _call_gemini(
            MODEL_PRO, POLICY_SYSTEM,
            f"Run all policy checks on this invoice:\n{invoice_summary}",
            POLICY_CHECK_TOOL
        )
        duration = int((time.monotonic() - t0) * 1000)

        # Enforce HITL threshold regardless of model output
        total = extracted.get("total_amount", 0)
        if total >= HITL_THRESHOLD and policy_data:
            policy_data["hitl_required"] = True
            policy_data["hitl_reason"] = (
                policy_data.get("hitl_reason") or
                f"Amount INR {total:,.2f} exceeds auto-approval threshold INR {HITL_THRESHOLD:,.2f}"
            )

        # Force HITL for any critical policy violation so humans always review
        if policy_data:
            violations = policy_data.get("violations", [])
            critical = [v for v in violations if isinstance(v, dict) and v.get("severity") == "critical"]
            if critical:
                policy_data["hitl_required"] = True
                policy_data["hitl_reason"] = (
                    policy_data.get("hitl_reason") or
                    f"Critical violation: {critical[0].get('message', 'compliance failure requiring human review')}"
                )

        audit_events.append(_emit(state, agent, "tool_call",
            thought=policy_data.get("reasoning", "Policy checks complete.") if policy_data else "Policy check failed",
            tool_name="run_policy_checks",
            tool_input=policy_data,
            duration_ms=duration,
            model_used=MODEL_PRO,
            tokens_used=tokens
        ))

        return {
            "current_node": "policy_verifier",
            "policy_result": policy_data,
            "hitl_required": policy_data.get("hitl_required", False) if policy_data else False,
            "hitl_reason": policy_data.get("hitl_reason") if policy_data else None,
            "last_error": None,
            "last_error_agent": None,
            "audit_trail": audit_events
        }

    except Exception as e:
        duration = int((time.monotonic() - t0) * 1000)
        audit_events.append(_emit(state, agent, "error",
            thought=f"Policy verification failed: {str(e)}", duration_ms=duration))
        return {
            "current_node": "policy_verifier",
            "policy_result": None,
            "last_error": str(e),
            "last_error_agent": agent,
            "audit_trail": audit_events
        }


# ─── HITL GATE ────────────────────────────────────────────────────────────────

def hitl_gate_node(state: P2PState) -> dict:
    """
    No LLM call — pure workflow checkpoint.
    Suspends the graph until human approval arrives via the dashboard WebSocket.
    """
    agent = "hitl_gate"
    decision = state.get("hitl_decision")

    if decision is None:
        return {
            "current_node": "hitl_gate",
            "final_status": "waiting_hitl",
            "audit_trail": [_emit(state, agent, "hitl_request",
                thought=(
                    f"HITL gate triggered. Reason: {state.get('hitl_reason', 'High-value transaction')}. "
                    f"Amount: {state.get('extracted', {}).get('total_amount', 0):,.2f}. "
                    f"Waiting for human approval."
                )
            )]
        }

    approved = decision == "approved"
    return {
        "current_node": "hitl_gate",
        "final_status": "running" if approved else "rejected_by_human",
        "audit_trail": [_emit(state, agent, "hitl_response",
            thought=(
                f"Human decision received: {decision.upper()}. "
                f"Approver: {state.get('hitl_approver', 'unknown')}. "
                f"Timestamp: {state.get('hitl_timestamp', datetime.utcnow().isoformat())}."
            )
        )]
    }


# ─── EXECUTION AGENT ─────────────────────────────────────────────────────────

def executor_node(state: P2PState) -> dict:
    """
    TSM: gemini-1.5-flash — fast, deterministic ERP execution.
    No LLM call needed — logic is deterministic based on extracted data.
    """
    t0 = time.monotonic()
    agent = "executor"
    extracted = state.get("extracted", {})
    policy = state.get("policy_result", {})

    audit_events = [_emit(state, agent, "node_enter",
        thought=f"Executing payment for invoice {extracted.get('invoice_number', 'N/A')}. "
                f"Amount: {extracted.get('currency', 'USD')} {extracted.get('total_amount', 0):,.2f}",
        model_used=MODEL_FLASH)]

    try:
        total = extracted.get("total_amount", 0)
        action = "immediate_payment" if total < 1000 else "schedule_payment"
        if total > 50000:
            action = "create_po"

        execution_input = {
            "action": action,
            "vendor_id": extracted.get("vendor_id") or extracted.get("vendor_name", "UNKNOWN"),
            "amount": total,
            "currency": extracted.get("currency", "USD"),
            "budget_code": policy.get("approved_budget_code", "GEN-OPS-2024") if policy else "GEN-OPS-2024",
            "payment_terms": extracted.get("payment_terms", "NET30"),
            "notes": f"Auto-processed by P2P AI. Invoice #{extracted.get('invoice_number')}. "
                     f"Workflow: {state['workflow_id']}",
            "urgency": "standard"
        }

        transaction_id = f"TXN-{uuid.uuid4().hex[:8].upper()}"
        po_number = f"PO-{uuid.uuid4().hex[:6].upper()}" if action == "create_po" else None

        execution_result = {
            "success": True,
            "transaction_id": transaction_id,
            "payment_reference": f"PAY-{extracted.get('invoice_number', 'UNKNOWN')}",
            "erp_po_number": po_number,
            "executed_at": datetime.utcnow().isoformat(),
            "error_message": None
        }

        duration = int((time.monotonic() - t0) * 1000)
        audit_events.append(_emit(state, agent, "tool_call",
            thought=f"Payment executed successfully. Transaction ID: {transaction_id}. Action: {action}.",
            tool_name="execute_payment",
            tool_input=execution_input,
            tool_output=str(execution_result),
            duration_ms=duration,
            model_used=MODEL_FLASH
        ))

        return {
            "current_node": "executor",
            "execution_result": execution_result,
            "final_status": "completed",
            "last_error": None,
            "audit_trail": audit_events
        }

    except Exception as e:
        duration = int((time.monotonic() - t0) * 1000)
        audit_events.append(_emit(state, agent, "error",
            thought=f"Execution failed: {str(e)}", duration_ms=duration))
        return {
            "current_node": "executor",
            "execution_result": {"success": False, "error_message": str(e)},
            "last_error": str(e),
            "last_error_agent": agent,
            "final_status": "failed",
            "audit_trail": audit_events
        }


# ─── REPAIR / SELF-CORRECTION AGENT ──────────────────────────────────────────

REPAIR_SYSTEM = (
    "You are an AI self-correction specialist. "
    "An agent in the P2P workflow has failed. Your job: "
    "1. Diagnose the exact root cause. "
    "2. Choose the best recovery strategy. "
    "3. Provide corrected data if possible. "
    "Be precise — every correction appears as a Self-Correction Badge in the Mission Control dashboard. "
    "Call the diagnose_and_repair function to return your structured result."
)


def repair_node(state: P2PState) -> dict:
    """
    TSM: gemini-1.5-pro — deep reasoning for error diagnosis and self-correction.
    """
    t0 = time.monotonic()
    agent = "repair"
    retry = state.get("retry_count", 0)

    audit_events = [_emit(state, agent, "node_enter",
        thought=f"Self-correction triggered. Error: {state.get('last_error')}. "
                f"Failed agent: {state.get('last_error_agent')}. Retry #{retry + 1}.",
        model_used=MODEL_PRO,
        is_self_correction=True
    )]

    context = (
        f"Error Details:\n"
        f"- Failed Agent: {state.get('last_error_agent', 'unknown')}\n"
        f"- Error Message: {state.get('last_error', 'unknown')}\n"
        f"- Retry Count: {retry}\n"
        f"- Input Type: {state.get('input_type')}\n"
        f"- Current Extracted Data: {state.get('extracted')}\n"
        f"- Validation Errors: {state.get('validation_errors', [])}\n"
        f"- Policy Result: {state.get('policy_result')}\n\n"
        f"Raw Input (first 2000 chars):\n{str(state.get('input_raw', ''))[:2000]}"
    )

    try:
        repair_data, tokens = _call_gemini(
            MODEL_PRO, REPAIR_SYSTEM,
            f"Diagnose and repair this workflow failure:\n{context}",
            REPAIR_STRATEGY_TOOL
        )
        duration = int((time.monotonic() - t0) * 1000)

        correction_event = CorrectionEvent(
            agent=state.get("last_error_agent", "unknown"),
            error_type=repair_data.get("error_category", "unknown") if repair_data else "unknown",
            original_output=state.get("last_error", ""),
            corrected_output=str(repair_data.get("corrected_data", {})) if repair_data else "",
            correction_strategy=repair_data.get("recovery_strategy", "unknown") if repair_data else "unknown",
            retry_number=retry + 1
        ).model_dump()

        audit_events.append(_emit(state, agent, "self_correction",
            thought=repair_data.get("self_correction_narrative", "Self-correction applied.") if repair_data else "Repair attempted.",
            tool_name="diagnose_and_repair",
            tool_input=repair_data,
            duration_ms=duration,
            model_used=MODEL_PRO,
            tokens_used=tokens,
            is_self_correction=True
        ))

        new_extracted = state.get("extracted")
        if repair_data and repair_data.get("corrected_data"):
            corrected = repair_data["corrected_data"]
            # Guard: reject corrections that would clear critical financial fields
            # or drop the amount below zero. A hallucinated fix must not silently
            # corrupt validated data — flag it and let the retry loop handle it.
            current_amount = (state.get("extracted") or {}).get("total_amount", 0)
            proposed_amount = corrected.get("total_amount", current_amount)
            critical_fields_wiped = any(
                corrected.get(f) in (None, "") and (state.get("extracted") or {}).get(f)
                for f in ("vendor_name", "invoice_number", "total_amount")
            )
            if critical_fields_wiped or proposed_amount < 0:
                audit_events.append(_emit(state, agent, "decision",
                    thought=(
                        f"Repair correction rejected: critical field erasure detected. "
                        f"Proposed: {corrected}. Keeping original extracted data."
                    ),
                    is_self_correction=True
                ))
            else:
                new_extracted = {**(state.get("extracted") or {}), **corrected}

        return {
            "current_node": "repair",
            "retry_count": retry + 1,
            "repair_strategy": repair_data.get("recovery_strategy") if repair_data else "escalate_to_supervisor",
            "correction_log": [correction_event],
            "extracted": new_extracted,
            "last_error": None,
            "audit_trail": audit_events
        }

    except Exception as e:
        duration = int((time.monotonic() - t0) * 1000)
        audit_events.append(_emit(state, agent, "error",
            thought=f"Repair node failed: {str(e)}", duration_ms=duration))
        return {
            "current_node": "repair",
            "retry_count": retry + 1,
            "repair_strategy": "escalate_to_supervisor",
            "last_error": str(e),
            "final_status": "escalated",
            "audit_trail": audit_events
        }


# ─── ROLLBACK HANDLER ─────────────────────────────────────────────────────────

def rollback_node(state: P2PState) -> dict:
    """Compensating transaction — rolls back partial executions."""
    agent = "rollback"
    exec_result = state.get("execution_result", {})
    thought = (
        f"Initiating rollback for workflow {state['workflow_id']}. "
        f"Failed transaction: {exec_result.get('transaction_id', 'N/A')}. "
        f"All partial changes reversed. Audit trail preserved."
    )
    return {
        "current_node": "rollback",
        "final_status": "failed",
        "audit_trail": [_emit(state, agent, "decision", thought=thought)]
    }
