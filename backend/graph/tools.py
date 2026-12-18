"""
Tool definitions for each Task-Specialized Model (TSM).
Tools are passed to the Claude API for structured extraction & verification.
"""

# ─── Extraction Agent Tools ───────────────────────────────────────────────────

INVOICE_EXTRACTION_TOOL = {
    "name": "extract_invoice_data",
    "description": (
        "Extract all structured fields from an invoice document. "
        "Return a complete InvoiceData object. Set extraction_confidence "
        "between 0.0 (unable to extract) and 1.0 (perfect confidence)."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "vendor_name":         {"type": "string", "description": "Legal name of the vendor/supplier"},
            "vendor_id":           {"type": "string", "description": "Vendor ID if present on invoice"},
            "invoice_number":      {"type": "string", "description": "Invoice reference number"},
            "invoice_date":        {"type": "string", "description": "Invoice date in ISO 8601 format"},
            "due_date":            {"type": "string", "description": "Payment due date in ISO 8601 format"},
            "line_items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "description": {"type": "string"},
                        "quantity":    {"type": "number"},
                        "unit_price":  {"type": "number"},
                        "total":       {"type": "number"},
                        "gl_code":     {"type": "string"}
                    },
                    "required": ["description", "quantity", "unit_price", "total"]
                }
            },
            "subtotal":             {"type": "number"},
            "tax":                  {"type": "number"},
            "total_amount":         {"type": "number", "description": "Final amount due"},
            "currency":             {"type": "string", "default": "USD"},
            "payment_terms":        {"type": "string", "description": "e.g. NET30, NET60"},
            "bank_details": {
                "type": "object",
                "properties": {
                    "bank_name":       {"type": "string"},
                    "account_number":  {"type": "string"},
                    "routing_number":  {"type": "string"},
                    "swift_code":      {"type": "string"}
                }
            },
            "extraction_confidence": {
                "type": "number",
                "minimum": 0.0,
                "maximum": 1.0,
                "description": "Your confidence in the extraction accuracy"
            },
            "missing_fields": {
                "type": "array",
                "items": {"type": "string"},
                "description": "List of required fields you could not extract"
            }
        },
        "required": ["vendor_name", "invoice_number", "total_amount", "extraction_confidence"]
    }
}

# ─── Policy Verifier Tools ────────────────────────────────────────────────────

POLICY_CHECK_TOOL = {
    "name": "run_policy_checks",
    "description": (
        "Run procurement policy checks on extracted invoice data. "
        "Return a detailed policy result with each check and its outcome."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "passed": {
                "type": "boolean",
                "description": "True if ALL critical checks passed"
            },
            "checks_run": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Names of all policy checks run"
            },
            "violations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "check": {"type": "string"},
                        "severity": {"type": "string", "enum": ["critical", "warning", "info"]},
                        "message": {"type": "string"},
                        "remediation": {"type": "string"}
                    }
                }
            },
            "risk_score": {
                "type": "number",
                "minimum": 0.0,
                "maximum": 1.0,
                "description": "Overall risk: 0=safe, 1=high risk"
            },
            "hitl_required": {
                "type": "boolean",
                "description": "Does this require human approval?"
            },
            "hitl_reason": {
                "type": "string",
                "description": "Why human approval is required, if applicable"
            },
            "approved_budget_code": {
                "type": "string",
                "description": "GL code / budget line to charge"
            },
            "reasoning": {
                "type": "string",
                "description": "Step-by-step policy reasoning for audit trail"
            }
        },
        "required": ["passed", "checks_run", "violations", "risk_score", "hitl_required"]
    }
}

# ─── Repair Agent Tools ───────────────────────────────────────────────────────

REPAIR_STRATEGY_TOOL = {
    "name": "diagnose_and_repair",
    "description": (
        "Analyze the current error, diagnose its root cause, and produce "
        "a corrected output or recovery strategy."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "root_cause": {
                "type": "string",
                "description": "Precise diagnosis of what went wrong"
            },
            "error_category": {
                "type": "string",
                "enum": [
                    "extraction_failure",
                    "ambiguous_data",
                    "missing_required_field",
                    "policy_violation_fixable",
                    "policy_violation_escalate",
                    "execution_failure",
                    "system_error"
                ]
            },
            "recovery_strategy": {
                "type": "string",
                "enum": [
                    "retry_with_broader_extraction",
                    "request_clarification",
                    "partial_extraction_proceed",
                    "escalate_to_supervisor",
                    "flag_for_human_review",
                    "modify_policy_parameters"
                ]
            },
            "corrected_data": {
                "type": "object",
                "description": "Corrected/patched data if recovery is possible"
            },
            "confidence": {
                "type": "number",
                "minimum": 0.0,
                "maximum": 1.0
            },
            "self_correction_narrative": {
                "type": "string",
                "description": "Human-readable explanation of the self-correction for audit"
            }
        },
        "required": ["root_cause", "error_category", "recovery_strategy", "confidence"]
    }
}

# ─── Execution Agent Tools ────────────────────────────────────────────────────

PAYMENT_EXECUTION_TOOL = {
    "name": "execute_payment",
    "description": (
        "Execute the payment/PO creation in the enterprise system. "
        "Simulates ERP integration for demo. Returns transaction details."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "action": {
                "type": "string",
                "enum": ["create_po", "approve_invoice", "schedule_payment", "immediate_payment"]
            },
            "vendor_id":      {"type": "string"},
            "amount":         {"type": "number"},
            "currency":       {"type": "string"},
            "budget_code":    {"type": "string"},
            "payment_terms":  {"type": "string"},
            "notes":          {"type": "string"},
            "urgency":        {"type": "string", "enum": ["standard", "expedited", "urgent"]}
        },
        "required": ["action", "amount", "currency", "budget_code"]
    }
}
