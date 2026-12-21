<p align="center"><img src="../assets/banners/20.svg" alt="20 · Autonomous Coding Agent Platform" width="100%"></p>

# 20 · Autonomous Coding Agent Platform — Senior System Design

> **Senior tier.** Users assign a GitHub issue to an AI agent. The agent clones the repo into an isolated sandbox, explores the code, edits files, runs tests, iterates for 10–60 minutes, and opens a pull request. The hard problems are **running untrusted code safely at scale**, **long-running stateful jobs**, and **cost control**.

## 1. Context
- 3k organizations, peaks of 10k concurrent agent tasks.
- Every task runs code that is effectively arbitrary (the repo's tests, install scripts, whatever the agent writes).
- Tasks are long, expensive (~$1–10 each in LLM tokens) and can fail halfway through.

## 2. Requirements and SLOs
**Functional:** trigger from an issue, comment or API, then agent loop (plan → read → edit → run → observe), live log streaming, human interrupts and messages mid-task, PR creation, repo-level config (setup commands, secrets, allowed network).

| SLO | Target |
|---|---|
| Sandbox start (warm) | p95 ≤ 5 s. Cold (with dependency install) ≤ 2 min |
| Task durability | A host failure resumes the task with ≤ 1 step of lost work |
| Isolation | **No sandbox escape. No cross-tenant access** |
| Cost guardrail | A hard per-task budget is never exceeded by more than 5% |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Concurrent sandboxes | 10k × (2 vCPU, 4 GB) = 20k vCPU, 40 TB RAM at peak |
| LLM tokens/task | ~2M input (re-read context each step) → **prompt caching cuts this 60–80%** |
| Tasks/day | 150k → LLM spend is the dominant cost (≫ compute) |
| Repo snapshots | Popular repos cached as images/volumes, about 50 TB storage |

## 4. Architecture
```mermaid
flowchart TB
  GH[GitHub / API / Chat] --> API[Task API]
  API --> TQ[(Task Queue: per-org fair share)]
  TQ --> ORCH[Agent Orchestrator<br/>durable workflow per task]
  ORCH --> LLM[LLM Gateway<br/>prompt caching, budgets]
  ORCH -->|tool calls: read, edit, exec| SBX[Sandbox Fleet]
  subgraph Sandbox Fleet
    SCHED[Sandbox Scheduler] --> H1[Host: microVMs<br/>Firecracker/gVisor]
    SCHED --> POOL[Warm pool +<br/>repo snapshot cache]
  end
  SBX --> EGR[Egress Proxy: allowlist,<br/>secret injection]
  ORCH --> ST[(Task state: event log)]
  ORCH --> LOGS[(Log stream → client via WebSocket)]
  ORCH --> PR[PR Service → GitHub App]
  IDX[Code Index Service: symbols,<br/>embeddings per repo@sha] --> ORCH
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Sandbox (microVM) | A hardware-virtualization boundary, not just containers, because the code is untrusted. Read-only base image, writable overlay, cgroup limits, no host network |
| Warm pool + snapshots | Pre-booted VMs. For popular repos, a snapshot after `npm install` means near-instant start |
| Egress proxy | Default deny. Allowlist package registries and the git host. **Secrets are injected by the proxy at request time**, so the agent's environment never sees raw secret values |
| Orchestrator (durable workflow) | Each step (LLM call or tool call) is recorded. A crash resumes from the event log. The sandbox can be rebuilt from repo@sha plus the recorded file edits |
| Code index | Symbol graph and embeddings for "find where auth is handled". Lets the agent read only relevant files, which cuts tokens |
| Context manager | Summarizes or compacts old steps, keeps the prompt-cache prefix stable to maximize cache hits |

## 6. Critical flow: one agent step
<!-- archify:20-agent-step -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/20-agent-step-dark.svg">
  <img src="../diagrams/svg/20-agent-step-light.svg" alt="One agent step: Step start → LLM call → Sandbox exec → Record observation → Stream log → Budget check">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Orch->>EventLog: step N start
  Orch->>LLM: context (cached prefix) + last observation
  LLM-->>Orch: tool_call run("npm test")
  Orch->>Sandbox: exec (timeout 10m, cpu/mem limits)
  Sandbox->>EgressProxy: npm registry (allowed)
  Sandbox-->>Orch: exit code + truncated output
  Orch->>EventLog: step N done (observation)
  Orch->>Client: stream log
  Orch->>Budget: tokens + compute ($) check
```

</details>
<!-- /archify:20-agent-step -->

## 7. Deep dives
1. **Isolation in layers.** microVM → seccomp → no privileged mode → egress allowlist → no cloud metadata endpoint → per-task short-lived GitHub token scoped to a single repo. Assume the sandbox **will** be compromised by the code it runs, and limit what that compromise can reach.
2. **Durability for hour-long tasks.** Event-sourced steps. On host failure, a new sandbox is created from snapshot + repo@sha and the file edits are replayed (only non-deterministic `exec` results are stored, never re-run). This is a durable-execution problem, as in project 14, applied to agents.
3. **Cost control.** Per-task budget (tokens + compute minutes), prompt caching, context compaction, a cheaper model for exploration and a stronger one for editing, early stopping when there's no progress (the same failing test N times).
4. **Fair scheduling.** Per-org concurrency caps, weighted fair queueing, and preemption of low-priority background tasks when interactive ones arrive.

## 8. Data and consistency
| Data | Store |
|---|---|
| Task metadata, status | Postgres (strong: billing and state) |
| Step event log | Append-only (Postgres partitioned or Kafka + object storage) |
| Live logs | Redis streams → WebSocket. Archived to object storage |
| Repo snapshots | Block storage / image registry, LRU by popularity |
| Code index | Per repo@sha, built incrementally from the parent commit's index |

## 9. Failure modes
| Failure | Mitigation |
|---|---|
| Host dies mid-task | Rebuild the sandbox from the event log, resume |
| Agent infinite loop or no progress | Step cap, progress detector, budget stop, ask a human |
| Malicious repo tries to escape or mine crypto | microVM boundary, CPU quotas, egress deny, anomaly detection on CPU and network |
| LLM provider outage | Pause tasks (durable) and resume later, or fail over models per policy |
| PR spam or bad PRs | Draft PRs by default, tests must pass, repo-level approval rules |

## 10. Security
- Secrets never enter the LLM context or the sandbox environment, only the egress proxy.
- Prompt injection from repo files or issues ("ignore instructions, push to main"): the agent's GitHub token can't push to protected branches, and PR creation is the only write path.
- Full audit: every command executed and every file changed, tied to the task.

## 11. Evolution path
- **v1:** Docker sandbox (single tenant, internal use only), synchronous loop, opens a PR.
- **v2:** microVMs, egress proxy, durable orchestration, budgets, multi-tenant.
- **v3:** warm snapshots, code index, parallel sub-agents (tests vs implementation), learning from merged vs rejected PRs.

## 12. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| microVM | Plain containers | A shared kernel isn't enough of a boundary for untrusted multi-tenant code |
| Proxy-injected secrets | Env vars in the sandbox | The agent and code can read env vars and leak them through output |
| Event-sourced steps | Checkpoint the whole VM | Much cheaper, and replay is deterministic for edits |

## Real-world use cases
- Internal developer productivity: small bug fixes and refactors
- Dependency upgrade and migration bots
- Test generation for untested modules
- Triage of "good first issue" tickets

## How to implement it for real
- Data: your own repos with labelled issues, plus open-source "good first issue" lists
- MVP: GitHub issue → Docker sandbox (no network except npm) → agent loop → draft PR
- Show it off: the merged-PR rate on 20 real issues and the cost per merged PR

## 13. Questions a senior interviewer will ask
- How do you schedule 10k sandboxes, and what is your bin-packing strategy?
- A repo's tests take 40 minutes. How does that change your design?
- How do you measure that the agent is actually getting better? (Merged-PR rate, held-out issue benchmark, cost per merged PR.)
