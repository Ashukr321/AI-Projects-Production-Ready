<p align="center"><img src="../assets/banners/14.svg" alt="14 · Workflow Automation Builder" width="100%"></p>

# 14 · AI Workflow Automation Builder — System Design

## 1. Problem
A no-code tool where users connect triggers (new form submission, new Stripe payment, a schedule), AI steps (summarize, classify, extract, generate) and actions (Slack message, update a CRM, send email) into workflows. Users can also describe a workflow in English and have the AI build it.

## 2. Requirements
**Functional**
- A visual DAG editor: triggers, steps, branches, loops, and AI nodes with prompt templates.
- "Describe it" mode: the LLM produces a workflow definition the user can edit.
- Run history with each step's input and output, retry, and replay.
- Connectors with OAuth and API-key credentials.

**Non-functional**
- **Durable execution:** a crash mid-run resumes from the last completed step. No lost or duplicated side effects.
- Fair multi-tenancy: one tenant's loop can't starve the others.
- Trigger-to-first-step latency under 5 s.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Active workflows | 500k | |
| Runs/day | 20M | **~230 runs/s avg, ~2k/s peak** |
| Steps/run | 5 (1–2 AI steps) | ~100M step executions/day, ~30M LLM calls |
| Run logs | 5 KB/step | **~500 GB/day**: hot for 7 days, then archived |

**Takeaway:** this is a **distributed workflow engine** first and an AI product second. Durability, idempotency and per-tenant isolation are the core.

## 4. High-level architecture
```mermaid
flowchart LR
  ED[Editor UI] --> API[API]
  API --> NL[NL→Workflow: LLM<br/>outputs JSON DAG, schema-validated]
  API --> WD[(Workflow Definitions - versioned)]
  TRG[Trigger Layer: webhooks,<br/>polling, cron] --> ENG[Execution Engine<br/>state machine per run]
  ENG --> RS[(Run State Store)]
  ENG --> TQ[(Task Queues per tenant tier)]
  TQ --> WK[Step Workers]
  WK --> AIN[AI Step Executor → LLM Gateway]
  WK --> CON[Connector Executors → 3rd-party APIs]
  WK --> VAULT[(Credential Vault)]
  WK -->|step result| ENG
  ENG --> LOG[(Run Logs - hot DB → cold storage)]
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Workflow definition | A versioned JSON DAG of nodes, edges and templated inputs (`{{trigger.email}}`). Runs pin the version they started with |
| NL→Workflow | The LLM gets the connector catalog (names, input/output schemas) and outputs a DAG. It is validated against the schema and connector types, then shown for editing. **Never auto-activated** |
| Trigger layer | Webhook endpoints, polling connectors with cursors, cron. Each event gets an `eventId` for dedupe |
| Execution engine | Event-sourced run state: `step_scheduled → step_completed/failed`. Decides the next nodes and evaluates branches |
| Step workers | Stateless. Pull a task, load credentials, execute, report. Heartbeats on long steps |
| AI step executor | Prompt template + inputs → LLM. Optional JSON schema output. Token cost charged to the tenant |

## 6. Run flow
<!-- archify:14-run-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/14-run-flow-dark.svg">
  <img src="../diagrams/svg/14-run-flow-light.svg" alt="Run flow: Trigger event → Run created → Task queued → Execute step → Step completed → Schedule next">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Trigger->>Engine: event(eventId) → start run (dedupe)
  Engine->>RunStore: run created, step1 scheduled
  Engine->>Queue: task(step1, idempotencyKey=run:step:attempt)
  Worker->>Queue: take
  Worker->>LLM/API: execute
  Worker->>Engine: completed(output)
  Engine->>RunStore: append event; schedule next nodes
  Note over Engine,Worker: crash anywhere → resume from the last recorded event
```

</details>
<!-- /archify:14-run-flow -->

## 7. Deep dives
- **Durability:** run state is an append-only event log. Resuming means replaying events and scheduling whatever isn't finished. (Equivalent to using Temporal, which is a valid build-vs-buy choice.)
- **Idempotent side effects:** each step gets a stable idempotency key, passed to APIs that support it. Steps marked non-idempotent aren't retried automatically after an uncertain failure, and the user is asked instead.
- **Multi-tenant fairness:** per-tenant concurrency limits and weighted fair queueing across tenants. Infinite-loop protection with a max steps per run and max runs per minute per workflow.
- **AI steps are just steps:** same retries and timeouts, plus output schema validation and a cost budget per run.

## 8. Data model
- `workflows {tenantId, name, activeVersion}`, `workflow_versions {workflowId, dag, createdAt}`
- `runs {workflowId, version, triggerEventId, status, startedAt}`
- `run_events {runId, seq, type, stepId, payloadRef}`: append-only
- `credentials {tenantId, connector, encryptedSecret}` in the vault
- `connectors {name, auth, actions[{inputSchema, outputSchema}]}`

## 9. Scaling and reliability
- The engine is partitioned by `runId` hash. Workers are scaled per queue, with separate pools for slow AI steps and fast HTTP steps.
- Large step payloads go to object storage, and only references are kept in the event log.
- Third-party outages: per-connector circuit breakers, then exponential retry, then the run is parked with an alert.

## 10. Security
- The credential vault uses envelope encryption. Secrets are only decrypted in the worker, never in logs.
- Custom code steps (if any) run sandboxed with no network except allowlisted hosts.
- Webhook triggers use secret URLs plus optional signature verification.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Event-sourced engine | Mutable run row | Crash recovery, replay, full audit |
| NL generates an editable DAG | The LLM runs the workflow live as an agent | Predictable, testable and cheap. The LLM designs, the engine executes |
| Build the engine | Temporal / Inngest | Build to learn, buy for production speed. Both are valid answers to discuss |

## Real-world use cases
- SME ops: lead from form → enrich with AI → CRM → Slack alert
- Support: classify incoming tickets and route them
- HR: summarize applications and schedule interviews
- Finance: invoice email → extract → spreadsheet

## How to implement it for real
- Connectors: webhooks, Slack, Google Sheets and email (each has free developer APIs)
- MVP: React Flow editor, durable engine with event log, 5 connectors, an AI step node, run history
- Show it off: kill a worker mid-run and show the workflow resuming without duplicate side effects
