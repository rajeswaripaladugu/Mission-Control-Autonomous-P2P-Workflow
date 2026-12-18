# P2P Mission Control — CLAUDE.md

Autonomous Procurement-to-Payment (P2P) workflow engine for **ET AI Hackathon 2026** (Problem Statement 2: Agentic AI for Autonomous Enterprise Workflows).

## Stack

| Layer | Technology |
|---|---|
| Orchestration | LangGraph 0.2.55 (StateGraph) |
| AI Models | Google Gemini (via `google-generativeai`) |
| Backend | FastAPI 0.115 + Uvicorn + WebSockets, Python |
| Database | PostgreSQL 16 (asyncpg + SQLAlchemy 2) — immutable audit trail |
| Frontend | React 18 + TypeScript + Vite + ReactFlow |
| Infra | Docker + Docker Compose |

## Project Structure

```
backend/
  main.py              # FastAPI app — routes + WebSocket manager + HITL suspension
  graph/
    state.py           # P2PState TypedDict + sub-models (InvoiceData, PolicyResult, etc.)
    workflow.py        # LangGraph StateGraph composition
    agents.py          # All AI agent implementations
    tools.py           # Tool definitions for agents
  db/
    models.py          # SQLAlchemy ORM models
    audit.py           # DB helpers: init_db, create_workflow_run, persist_audit_events, etc.
frontend/
  src/
    App.tsx            # Root component
    components/
      AutoDemo.tsx     # Automated demo mode
      HITLGate.tsx     # Human-in-the-loop approval UI
      NodeGraph.tsx    # ReactFlow workflow visualization
      ReasoningFeed.tsx # Live agent thoughts
      DecisionTrail.tsx # Audit trail viewer
      SLAMonitor.tsx   # SLA / timing panel
      JudgeExport.tsx  # Export for hackathon judges
      WorkflowInput.tsx # Input form (NL + PDF upload)
      StatsPanel.tsx   # Summary stats
    hooks/
      useWebSocket.ts  # WebSocket hook for live updates
    types/index.ts     # Shared TypeScript types
docker-compose.yml     # postgres + backend + frontend services
```

## Running Locally

### With Docker (recommended)
```bash
cp .env.example .env   # fill in GEMINI_API_KEY
docker compose up --build
```
- Frontend: http://localhost:3000
- Backend API: http://localhost:8000
- API docs: http://localhost:8000/docs

### Without Docker
```bash
# Backend
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# Frontend
cd frontend
npm install
npm run dev
```

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | required | Google Gemini API key |
| `DATABASE_URL` | `postgresql+asyncpg://p2p_user:p2p_pass@localhost:5432/p2p_audit` | PostgreSQL connection |
| `HITL_THRESHOLD` | `10000` | Auto-escalate to HITL if invoice amount >= this value |

## API Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/workflows/start` | Start workflow from NL/text input |
| POST | `/workflows/upload` | Start workflow from PDF upload |
| POST | `/workflows/{id}/hitl` | Submit HITL approval/rejection |
| GET | `/workflows/{id}/audit` | Fetch immutable audit trail |
| GET | `/workflows` | List recent workflow runs |
| GET | `/health` | Health check |
| WS | `/ws/{workflow_id}` | Per-workflow real-time updates |
| WS | `/ws/dashboard` | Global dashboard feed |

## Agent Pipeline

```
Supervisor → Extraction Agent → Policy Verifier → [HITL Gate] → Executor
                    ↑                                               |
                    └──────────── Repair Agent ←────────────────────
```

1. **Supervisor** (routes and escalates)
2. **Extraction Agent** (PDF/NL → structured `InvoiceData` with confidence score)
3. **Policy Verifier** (7-point compliance checks, risk score 0–1.0)
4. **HITL Gate** — triggers when `amount >= $10,000` OR `risk_score > 0.5`
5. **Executor** (creates PO, schedules payment → `ExecutionResult`)
6. **Repair Agent** (self-correction loop, max 3 retries)
7. **Rollback Handler** (compensation on failure)

## State Model

`P2PState` (TypedDict in `backend/graph/state.py`) is the single source of truth. Key fields:
- `extracted` — serialized `InvoiceData`
- `policy_result` — serialized `PolicyResult`
- `hitl_required` / `hitl_decision` / `hitl_approver`
- `retry_count` / `max_retries` / `correction_log`
- `final_status` — `running | waiting_hitl | completed | rejected_by_human | failed | escalated`
- `audit_trail` — append-only list of `AuditEvent` dicts (uses `operator.add`)

## Key Conventions

- All audit events are immutable — never edit `audit_trail` entries after creation.
- HITL suspension uses `asyncio.Event` — workflow task pauses at `waiting_hitl` status, resumes on POST to `/workflows/{id}/hitl` (5-minute timeout then auto-reject).
- WebSocket messages use `type` field: `state_update`, `hitl_required`, `workflow_complete`, `error`.
- Frontend connects to `ws://localhost:8000/ws/{workflow_id}` for per-workflow updates.
