"""
LangGraph StateGraph — The core orchestration engine.
Defines ALL nodes, conditional edges, and self-correction loops.
This is the "brain" of the autonomous P2P system.
"""
from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver
from .state import P2PState
from .agents import (
    supervisor_node,
    extractor_node,
    policy_verifier_node,
    hitl_gate_node,
    executor_node,
    repair_node,
    rollback_node
)


# ─── Conditional Edge Routers ─────────────────────────────────────────────────

def route_after_supervisor(state: P2PState) -> str:
    """Supervisor always routes to extraction first."""
    return "extractor"


def route_after_extraction(state: P2PState) -> str:
    """
    Self-correction decision point #1.
    If extraction fails → repair loop. If OK → policy check.
    """
    if state.get("last_error") or state.get("extracted") is None:
        retry = state.get("retry_count", 0)
        max_retries = state.get("max_retries", 3)
        if retry >= max_retries:
            return "hitl_gate"
        return "repair"
    return "policy_verifier"


def route_after_repair(state: P2PState) -> str:
    """
    After repair, decide where to re-route based on which agent failed.
    """
    failed_agent = state.get("last_error_agent", "")
    strategy = state.get("repair_strategy", "escalate_to_supervisor")
    retry = state.get("retry_count", 0)
    max_retries = state.get("max_retries", 3)

    if retry >= max_retries or strategy == "escalate_to_supervisor" or state.get("final_status") == "escalated":
        return "hitl_gate"

    if failed_agent == "extractor" or strategy in ("retry_with_broader_extraction", "partial_extraction_proceed"):
        return "extractor"

    if failed_agent == "policy_verifier":
        return "policy_verifier"

    if failed_agent == "executor":
        return "rollback"

    return "extractor"  # default: retry extraction


def route_after_policy(state: P2PState) -> str:
    """
    Self-correction decision point #2.
    If critical policy violation → repair. If HITL needed → hitl_gate. If clean → execute.
    """
    policy = state.get("policy_result", {})
    if policy is None:
        return "repair"

    # HITL check takes priority — always send to human if flagged
    if state.get("hitl_required") or policy.get("hitl_required"):
        return "hitl_gate"

    # Check for critical violations only if HITL not required
    violations = policy.get("violations", [])
    critical = [v for v in violations if isinstance(v, dict) and v.get("severity") == "critical"]
    if critical:
        retry = state.get("retry_count", 0)
        max_retries = state.get("max_retries", 3)
        if retry < max_retries:
            return "repair"
        return "hitl_gate"

    return "executor"


def route_after_hitl(state: P2PState) -> str:
    """
    HITL decision router.
    Graph is interrupted BEFORE this node via interrupt_before=["hitl_gate"].
    By the time this router runs, hitl_decision is always set by the resume call.
    """
    decision = state.get("hitl_decision")
    if decision == "approved":
        return "executor"
    return "rejected"


def route_after_execution(state: P2PState) -> str:
    """
    Final routing. Success → END. Failure → rollback.
    """
    exec_result = state.get("execution_result", {})
    if exec_result and exec_result.get("success"):
        return "success"
    return "rollback"


# ─── Build the Graph ──────────────────────────────────────────────────────────

def build_p2p_graph():
    """
    Constructs and compiles the LangGraph StateGraph.
    Returns a compiled, runnable graph.
    """
    graph = StateGraph(P2PState)

    # Register all nodes
    graph.add_node("supervisor",        supervisor_node)
    graph.add_node("extractor",         extractor_node)
    graph.add_node("policy_verifier",   policy_verifier_node)
    graph.add_node("hitl_gate",         hitl_gate_node)
    graph.add_node("executor",          executor_node)
    graph.add_node("repair",            repair_node)
    graph.add_node("rollback",          rollback_node)

    # Entry point
    graph.set_entry_point("supervisor")

    # ─── Conditional edges (the self-correction logic lives here) ─────────────

    graph.add_conditional_edges(
        "supervisor",
        route_after_supervisor,
        {
            "extractor": "extractor"
        }
    )

    graph.add_conditional_edges(
        "extractor",
        route_after_extraction,
        {
            "policy_verifier": "policy_verifier",
            "repair":          "repair",
            "hitl_gate":       "hitl_gate",
        }
    )

    graph.add_conditional_edges(
        "repair",
        route_after_repair,
        {
            "extractor":        "extractor",
            "policy_verifier":  "policy_verifier",
            "rollback":         "rollback",
            "hitl_gate":        "hitl_gate",
        }
    )

    graph.add_conditional_edges(
        "policy_verifier",
        route_after_policy,
        {
            "hitl_gate":    "hitl_gate",
            "executor":     "executor",
            "repair":       "repair",
            "escalated":    END
        }
    )

    graph.add_conditional_edges(
        "hitl_gate",
        route_after_hitl,
        {
            "executor":  "executor",
            "rejected":  END
        }
    )

    graph.add_conditional_edges(
        "executor",
        route_after_execution,
        {
            "success":   END,
            "rollback":  "rollback"
        }
    )

    graph.add_edge("rollback", END)

    # MemorySaver checkpointer enables interrupt/resume for HITL.
    # interrupt_before=["hitl_gate"] suspends the graph cleanly before
    # the HITL node executes; main.py resumes it with hitl_decision injected.
    checkpointer = MemorySaver()
    return graph.compile(
        checkpointer=checkpointer,
        interrupt_before=["hitl_gate"]
    )


# Singleton compiled graph
p2p_graph = build_p2p_graph()
