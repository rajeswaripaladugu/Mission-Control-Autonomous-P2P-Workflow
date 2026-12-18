"""
Mission Control — FastAPI Backend
Serves the P2P LangGraph workflow over HTTP + WebSocket.
WebSocket broadcasts every state change in real-time to the dashboard.
"""
import os
import uuid
import asyncio
import json
from datetime import datetime
from typing import Optional, Dict, Set
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import structlog

from graph.state import P2PState
from graph.workflow import p2p_graph
from db.audit import init_db, create_workflow_run, persist_audit_events, finalize_workflow, get_audit_trail, get_all_workflows

log = structlog.get_logger()

# ─── WebSocket Connection Manager ────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[str, Set[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, workflow_id: str):
        await websocket.accept()
        if workflow_id not in self.active_connections:
            self.active_connections[workflow_id] = set()
        self.active_connections[workflow_id].add(websocket)

    def disconnect(self, websocket: WebSocket, workflow_id: str):
        if workflow_id in self.active_connections:
            self.active_connections[workflow_id].discard(websocket)

    async def broadcast(self, workflow_id: str, message: dict):
        if workflow_id not in self.active_connections:
            return
        dead = set()
        for ws in self.active_connections[workflow_id]:
            try:
                await ws.send_json(message)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.active_connections[workflow_id].discard(ws)

    async def broadcast_all(self, message: dict):
        for wid in list(self.active_connections.keys()):
            await self.broadcast(wid, message)


manager = ConnectionManager()

# ─── HITL Suspension Mechanism ────────────────────────────────────────────────
# When HITL is required, the workflow task is suspended here.
# The frontend sends approval via POST /workflows/{id}/hitl
# which sets the event, resuming the graph.

hitl_events: Dict[str, asyncio.Event] = {}
hitl_decisions: Dict[str, dict] = {}


# ─── App Lifecycle ────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    log.info("p2p_mission_control_ready")
    yield
    log.info("shutdown")


app = FastAPI(
    title="P2P Mission Control",
    description="Autonomous Procurement-to-Payment — ET AI Hackathon 2026",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Request / Response Models ────────────────────────────────────────────────

class StartWorkflowRequest(BaseModel):
    input_type: str = "nl_request"
    input_raw: str
    input_filename: Optional[str] = None


class HITLDecisionRequest(BaseModel):
    decision: str       # "approved" | "rejected"
    approver: str = "dashboard_user"
    reason: Optional[str] = None


# ─── Core Workflow Runner ─────────────────────────────────────────────────────

async def _stream_until_interrupt(workflow_id: str, state: dict, thread_config: dict, last_audit_count: int) -> tuple[dict, int]:
    """
    Stream graph execution until completion or HITL interrupt.
    Returns (final_state_snapshot, audit_event_count).
    """
    async for chunk in p2p_graph.astream(state, thread_config):
        for node_name, delta in chunk.items():
            if not isinstance(delta, dict):
                continue
            for k, v in delta.items():
                if k == "audit_trail" and isinstance(v, (list, tuple)):
                    state[k] = list(state.get(k, [])) + list(v)
                else:
                    state[k] = v

            new_events = state.get("audit_trail", [])[last_audit_count:]
            if new_events:
                await persist_audit_events(workflow_id, new_events)
                last_audit_count = len(state.get("audit_trail", []))

            await manager.broadcast(workflow_id, {
                "type": "state_update",
                "workflow_id": workflow_id,
                "current_node": state.get("current_node", node_name),
                "final_status": state.get("final_status"),
                "retry_count": state.get("retry_count", 0),
                "hitl_required": state.get("hitl_required", False),
                "new_events": new_events,
                "timestamp": datetime.utcnow().isoformat()
            })
    return state, last_audit_count


async def run_workflow(workflow_id: str, initial_state: P2PState):
    """
    Runs the LangGraph workflow, broadcasting every state change via WebSocket.
    HITL is handled via LangGraph's interrupt_before mechanism — the graph is
    suspended cleanly at the hitl_gate node boundary, then resumed with the
    human decision injected into the thread state via a second astream call.
    """
    # Each workflow gets its own LangGraph thread so MemorySaver can checkpoint it.
    thread_config = {"configurable": {"thread_id": workflow_id}, "recursion_limit": 50}
    state = initial_state
    last_audit_count = 0

    try:
        # Phase 1: Run until completion or HITL interrupt
        state, last_audit_count = await _stream_until_interrupt(
            workflow_id, state, thread_config, last_audit_count
        )

        # Phase 2: If the graph was interrupted for HITL, handle it
        graph_state = p2p_graph.get_state(thread_config)
        next_nodes = list(graph_state.next) if graph_state and graph_state.next else []
        if "hitl_gate" in next_nodes or state.get("hitl_required"):
            log.info("hitl_suspended", workflow_id=workflow_id)

            # Register the event BEFORE broadcasting to eliminate the race window
            # where a fast user could POST /hitl before the event exists (→ 404)
            event = asyncio.Event()
            hitl_events[workflow_id] = event

            hitl_payload = {
                "type": "hitl_required",
                "workflow_id": workflow_id,
                "reason": state.get("hitl_reason"),
                "invoice": state.get("extracted"),
                "risk_score": state.get("policy_result", {}).get("risk_score", 0) if state.get("policy_result") else 0,
            }
            await manager.broadcast(workflow_id, hitl_payload)

            # Wait for human decision (5-minute timeout → auto-reject)
            # Re-broadcast every 5s in case WebSocket reconnected and missed the first message
            async def wait_with_rebroadcast():
                for _ in range(60):  # 60 × 5s = 5 min
                    if event.is_set():
                        return
                    await asyncio.sleep(5)
                    if not event.is_set():
                        await manager.broadcast(workflow_id, hitl_payload)

            try:
                await asyncio.wait_for(
                    asyncio.gather(event.wait(), wait_with_rebroadcast()),
                    timeout=300
                )
            except asyncio.TimeoutError:
                log.warning("hitl_timeout", workflow_id=workflow_id)
                hitl_decisions[workflow_id] = {
                    "decision": "rejected",
                    "approver": "system",
                    "reason": "Auto-rejected after 5-minute timeout"
                }

            hitl_events.pop(workflow_id, None)
            d = hitl_decisions.pop(workflow_id, {"decision": "rejected", "approver": "system"})

            # Inject human decision into the checkpointed thread state and resume
            p2p_graph.update_state(thread_config, {
                "hitl_decision": d["decision"],
                "hitl_approver": d.get("approver"),
                "hitl_timestamp": datetime.utcnow().isoformat(),
                "final_status": "running"
            })

            state = {**state,
                     "hitl_decision": d["decision"],
                     "hitl_approver": d.get("approver"),
                     "hitl_timestamp": datetime.utcnow().isoformat(),
                     "final_status": "running"}

            # Phase 3: Resume from hitl_gate to completion
            state, last_audit_count = await _stream_until_interrupt(
                workflow_id, state, thread_config, last_audit_count
            )

    except Exception as e:
        log.error("workflow_failed", workflow_id=workflow_id, error=str(e))
        state["final_status"] = "failed"
        await manager.broadcast(workflow_id, {
            "type": "error",
            "workflow_id": workflow_id,
            "error": str(e)
        })

    finally:
        await finalize_workflow(workflow_id, state)
        await manager.broadcast(workflow_id, {
            "type": "workflow_complete",
            "workflow_id": workflow_id,
            "final_status": state.get("final_status"),
            "execution_result": state.get("execution_result"),
            "retry_count": state.get("retry_count", 0),
            "self_corrections": len([e for e in state.get("audit_trail", []) if e.get("is_self_correction")])
        })


# ─── API Routes ───────────────────────────────────────────────────────────────

@app.post("/workflows/start")
async def start_workflow(request: StartWorkflowRequest):
    """Start a new P2P workflow from text/NL input."""
    workflow_id = str(uuid.uuid4())
    await create_workflow_run(workflow_id, request.input_type, request.input_filename)

    initial_state: P2PState = {
        "workflow_id": workflow_id,
        "created_at": datetime.utcnow().isoformat(),
        "input_type": request.input_type,
        "input_raw": request.input_raw,
        "input_filename": request.input_filename,
        "extracted": None,
        "extraction_confidence": 0.0,
        "validation_errors": [],
        "policy_result": None,
        "retry_count": 0,
        "max_retries": 2,
        "correction_log": [],
        "last_error": None,
        "last_error_agent": None,
        "repair_strategy": None,
        "hitl_required": False,
        "hitl_reason": None,
        "hitl_decision": None,
        "hitl_approver": None,
        "hitl_timestamp": None,
        "execution_result": None,
        "final_status": "running",
        "current_node": "supervisor",
        "audit_trail": []
    }

    # Run workflow in background — results streamed via WebSocket
    asyncio.create_task(run_workflow(workflow_id, initial_state))

    return {"workflow_id": workflow_id, "status": "started"}


@app.post("/workflows/upload")
async def upload_invoice(
    file: UploadFile = File(...),
    input_type: str = Form("invoice_pdf")
):
    """Start workflow from PDF/file upload."""
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:  # 10 MB hard cap
        raise HTTPException(413, "File too large. Maximum 10 MB.")

    # Extract text from PDF
    try:
        import pdfplumber, io
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            text = "\n".join(page.extract_text() or "" for page in pdf.pages)
    except Exception:
        text = content.decode("utf-8", errors="ignore")

    workflow_id = str(uuid.uuid4())
    await create_workflow_run(workflow_id, input_type, file.filename)

    initial_state: P2PState = {
        "workflow_id": workflow_id,
        "created_at": datetime.utcnow().isoformat(),
        "input_type": input_type,
        "input_raw": text,
        "input_filename": file.filename,
        "extracted": None,
        "extraction_confidence": 0.0,
        "validation_errors": [],
        "policy_result": None,
        "retry_count": 0,
        "max_retries": 2,
        "correction_log": [],
        "last_error": None,
        "last_error_agent": None,
        "repair_strategy": None,
        "hitl_required": False,
        "hitl_reason": None,
        "hitl_decision": None,
        "hitl_approver": None,
        "hitl_timestamp": None,
        "execution_result": None,
        "final_status": "running",
        "current_node": "supervisor",
        "audit_trail": []
    }

    asyncio.create_task(run_workflow(workflow_id, initial_state))
    return {"workflow_id": workflow_id, "status": "started", "filename": file.filename}


@app.post("/workflows/{workflow_id}/hitl")
async def submit_hitl_decision(workflow_id: str, request: HITLDecisionRequest):
    """Submit human approval/rejection for a waiting workflow."""
    if request.decision not in ("approved", "rejected"):
        raise HTTPException(400, "decision must be 'approved' or 'rejected'")

    hitl_decisions[workflow_id] = {
        "decision": request.decision,
        "approver": request.approver,
        "reason": request.reason
    }

    if workflow_id in hitl_events:
        hitl_events[workflow_id].set()
        return {"status": "decision_received", "decision": request.decision}

    raise HTTPException(404, f"No workflow {workflow_id} is waiting for HITL")


@app.get("/workflows/{workflow_id}/audit")
async def get_workflow_audit(workflow_id: str):
    """Retrieve the complete immutable audit trail for a workflow."""
    trail = await get_audit_trail(workflow_id)
    return {"workflow_id": workflow_id, "events": trail, "count": len(trail)}


@app.get("/workflows")
async def list_workflows(limit: int = 50):
    """List recent workflow runs for the dashboard."""
    runs = await get_all_workflows(limit)
    return {"workflows": runs}


@app.get("/health")
async def health():
    return {"status": "ok", "service": "P2P Mission Control", "version": "1.0.0"}


# ─── WebSocket Endpoint ───────────────────────────────────────────────────────

@app.websocket("/ws/{workflow_id}")
async def workflow_websocket(websocket: WebSocket, workflow_id: str):
    """
    Real-time workflow updates.
    Frontend connects here to receive live node transitions, agent thoughts,
    and HITL prompts.
    """
    await manager.connect(websocket, workflow_id)
    try:
        while True:
            # Keep connection alive, receive any client messages
            data = await websocket.receive_text()
            msg = json.loads(data)
            if msg.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        manager.disconnect(websocket, workflow_id)


@app.websocket("/ws/dashboard")
async def dashboard_websocket(websocket: WebSocket):
    """Global dashboard feed — all workflow events."""
    await manager.connect(websocket, "__global__")
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, "__global__")
