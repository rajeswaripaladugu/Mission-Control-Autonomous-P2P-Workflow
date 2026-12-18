"""
Audit trail persistence layer.
Writes LangGraph state events to PostgreSQL with immutable semantics.
Falls back to in-memory store if DB is unavailable (demo mode).
"""
import os
import uuid
import asyncio
from datetime import datetime
from typing import List, Optional, Dict, Any
import structlog

log = structlog.get_logger()

# In-memory store for demo mode (when PostgreSQL is not available)
_in_memory_workflows: Dict[str, dict] = {}
_in_memory_events: Dict[str, List[dict]] = {}
_db_available = False

try:
    from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy import select
    from .models import Base, WorkflowRun, AuditEvent, HITLDecision

    DATABASE_URL = os.getenv(
        "DATABASE_URL",
        "sqlite+aiosqlite:///./p2p_audit.db"
    )
    engine = create_async_engine(DATABASE_URL, echo=False)
    AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    _db_available = True
except Exception as e:
    log.warning("database_unavailable", error=str(e), mode="in_memory_fallback")


async def init_db():
    """Create all tables. Called on startup."""
    if not _db_available:
        log.info("demo_mode", message="Running with in-memory store")
        return
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    log.info("database_ready")


async def create_workflow_run(workflow_id: str, input_type: str, input_filename: Optional[str] = None) -> str:
    """Initialize a new workflow run record."""
    if not _db_available:
        _in_memory_workflows[workflow_id] = {
            "id": workflow_id,
            "created_at": datetime.utcnow().isoformat(),
            "status": "running",
            "input_type": input_type,
            "input_filename": input_filename,
            "retry_count": 0,
            "self_corrections": 0,
        }
        _in_memory_events[workflow_id] = []
        return workflow_id

    async with AsyncSessionLocal() as session:
        run = WorkflowRun(
            id=workflow_id,
            input_type=input_type,
            input_filename=input_filename,
            status="running"
        )
        session.add(run)
        await session.commit()
    return workflow_id


async def persist_audit_events(workflow_id: str, events: List[dict]):
    """Bulk-insert audit events. Append-only — never updates."""
    if not events:
        return

    if not _db_available:
        if workflow_id not in _in_memory_events:
            _in_memory_events[workflow_id] = []
        _in_memory_events[workflow_id].extend(events)
        return

    async with AsyncSessionLocal() as session:
        for ev in events:
            db_event = AuditEvent(
                id=ev.get("event_id") or str(uuid.uuid4()),
                workflow_id=workflow_id,
                sequence_number=ev.get("sequence_number", 0),
                timestamp=datetime.fromisoformat(ev["timestamp"]) if ev.get("timestamp") else datetime.utcnow(),
                agent_name=ev.get("agent_name", "unknown"),
                event_type=ev.get("event_type", "unknown"),
                thought=ev.get("thought"),
                tool_name=ev.get("tool_name"),
                tool_input=ev.get("tool_input"),
                tool_output=ev.get("tool_output"),
                is_self_correction=ev.get("is_self_correction", False),
                duration_ms=ev.get("duration_ms"),
                model_used=ev.get("model_used"),
                tokens_used=ev.get("tokens_used"),
                source_citation=ev.get("source_citation"),
            )
            session.add(db_event)
        await session.commit()


async def finalize_workflow(workflow_id: str, final_state: dict):
    """Update workflow run with final results and metrics."""
    audit_trail = final_state.get("audit_trail", [])
    self_corrections = sum(1 for e in audit_trail if e.get("is_self_correction"))
    total_tokens = sum(e.get("tokens_used") or 0 for e in audit_trail)

    if not _db_available:
        if workflow_id in _in_memory_workflows:
            _in_memory_workflows[workflow_id].update({
                "status": "done",
                "final_status": final_state.get("final_status"),
                "extracted_data": final_state.get("extracted"),
                "policy_result": final_state.get("policy_result"),
                "execution_result": final_state.get("execution_result"),
                "retry_count": final_state.get("retry_count", 0),
                "self_corrections": self_corrections,
                "hitl_required": final_state.get("hitl_required", False),
                "total_tokens_used": total_tokens,
            })
        return

    async with AsyncSessionLocal() as session:
        result = await session.execute(
            select(WorkflowRun).where(WorkflowRun.id == workflow_id)
        )
        run = result.scalar_one_or_none()
        if run:
            run.status = "done"
            run.final_status = final_state.get("final_status")
            run.extracted_data = final_state.get("extracted")
            run.policy_result = final_state.get("policy_result")
            run.execution_result = final_state.get("execution_result")
            run.retry_count = final_state.get("retry_count", 0)
            run.self_corrections = self_corrections
            run.hitl_required = final_state.get("hitl_required", False)
            run.total_tokens_used = total_tokens
            await session.commit()


async def get_audit_trail(workflow_id: str) -> List[dict]:
    """Retrieve the complete audit trail for a workflow."""
    if not _db_available:
        return _in_memory_events.get(workflow_id, [])

    async with AsyncSessionLocal() as session:
        result = await session.execute(
            select(AuditEvent)
            .where(AuditEvent.workflow_id == workflow_id)
            .order_by(AuditEvent.sequence_number)
        )
        events = result.scalars().all()
        return [
            {
                "event_id": str(e.id),
                "workflow_id": str(e.workflow_id),
                "sequence_number": e.sequence_number,
                "timestamp": e.timestamp.isoformat(),
                "agent_name": e.agent_name,
                "event_type": e.event_type,
                "thought": e.thought,
                "tool_name": e.tool_name,
                "tool_input": e.tool_input,
                "is_self_correction": e.is_self_correction,
                "duration_ms": e.duration_ms,
                "model_used": e.model_used,
                "tokens_used": e.tokens_used,
                "source_citation": e.source_citation,
            }
            for e in events
        ]


async def get_all_workflows(limit: int = 50) -> List[dict]:
    """List recent workflow runs for the dashboard."""
    if not _db_available:
        return list(_in_memory_workflows.values())[-limit:]

    async with AsyncSessionLocal() as session:
        result = await session.execute(
            select(WorkflowRun).order_by(WorkflowRun.created_at.desc()).limit(limit)
        )
        runs = result.scalars().all()
        return [
            {
                "id": str(r.id),
                "created_at": r.created_at.isoformat(),
                "status": r.status,
                "final_status": r.final_status,
                "input_type": r.input_type,
                "retry_count": r.retry_count,
                "self_corrections": r.self_corrections,
                "hitl_required": r.hitl_required,
                "total_tokens_used": r.total_tokens_used,
            }
            for r in runs
        ]
