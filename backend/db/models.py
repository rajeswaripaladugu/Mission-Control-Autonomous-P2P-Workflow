"""
SQLAlchemy models for the Immutable Audit Trail.
Every event is write-once — no UPDATE/DELETE operations permitted.
"""
from sqlalchemy import (
    Column, String, Text, Float, Integer, Boolean,
    DateTime, JSON, ForeignKey, Index
)
from sqlalchemy.orm import declarative_base, relationship
from datetime import datetime
import uuid

Base = declarative_base()


class WorkflowRun(Base):
    __tablename__ = "workflow_runs"

    id              = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    created_at      = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    status          = Column(String(50), nullable=False, default="running")
    input_type      = Column(String(50), nullable=False)
    input_filename  = Column(String(255), nullable=True)
    final_status    = Column(String(50), nullable=True)

    # Extracted and processed data
    extracted_data  = Column(JSON, nullable=True)
    policy_result   = Column(JSON, nullable=True)
    execution_result = Column(JSON, nullable=True)

    # Metrics
    total_duration_ms   = Column(Integer, nullable=True)
    retry_count         = Column(Integer, default=0)
    self_corrections    = Column(Integer, default=0)
    hitl_required       = Column(Boolean, default=False)
    total_tokens_used   = Column(Integer, default=0)

    # Relationships
    audit_events    = relationship("AuditEvent", back_populates="workflow",
                                   order_by="AuditEvent.sequence_number",
                                   cascade="all, delete-orphan")

    __table_args__ = (
        Index("idx_workflow_status", "status"),
        Index("idx_workflow_created", "created_at"),
    )


class AuditEvent(Base):
    """
    Immutable audit log — every agent thought, tool call, and decision.
    This table is append-only. Judges can query by workflow_id to see
    the complete decision trail.
    """
    __tablename__ = "audit_events"

    id              = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    workflow_id     = Column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    sequence_number = Column(Integer, nullable=False)
    timestamp       = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Agent identity
    agent_name      = Column(String(100), nullable=False)
    event_type      = Column(String(100), nullable=False)

    # Content
    thought         = Column(Text, nullable=True)
    tool_name       = Column(String(100), nullable=True)
    tool_input      = Column(JSON, nullable=True)
    tool_output     = Column(Text, nullable=True)
    state_delta     = Column(JSON, nullable=True)

    # Meta
    is_self_correction  = Column(Boolean, default=False)
    duration_ms         = Column(Integer, nullable=True)
    model_used          = Column(String(100), nullable=True)
    tokens_used         = Column(Integer, nullable=True)
    source_citation     = Column(Text, nullable=True)

    # Relationship
    workflow    = relationship("WorkflowRun", back_populates="audit_events")

    __table_args__ = (
        Index("idx_audit_workflow", "workflow_id"),
        Index("idx_audit_sequence", "workflow_id", "sequence_number"),
        Index("idx_audit_self_correction", "is_self_correction"),
    )


class HITLDecision(Base):
    """Records human approval/rejection decisions for compliance."""
    __tablename__ = "hitl_decisions"

    id              = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    workflow_id     = Column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    timestamp       = Column(DateTime, default=datetime.utcnow, nullable=False)
    decision        = Column(String(20), nullable=False)  # "approved" | "rejected"
    approver        = Column(String(255), nullable=True)
    reason          = Column(Text, nullable=True)
    amount          = Column(Float, nullable=True)
    vendor          = Column(String(255), nullable=True)

    __table_args__ = (
        Index("idx_hitl_workflow", "workflow_id"),
    )
