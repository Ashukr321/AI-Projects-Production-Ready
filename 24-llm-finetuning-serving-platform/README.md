<p align="center"><img src="../assets/banners/24.svg" alt="24 · LLM Fine-tuning &amp; Serving Platform" width="100%"></p>

# 24 · LLM Fine-tuning & Model Serving Platform (MLOps) — Senior System Design

> **Senior tier.** An internal or SaaS platform where teams bring data, fine-tune open-weight models (LoRA adapters), evaluate them, and deploy them behind an autoscaling inference endpoint, sharing an expensive GPU fleet. The hard problems are **GPU scheduling and utilization**, **serving many fine-tuned variants cheaply**, and **safe model rollouts**.

## 1. Context
- 400 GPUs (a mix of H100 and L40S-class), costing ~$1.5M/month, which is the company's biggest infrastructure line.
- 300 fine-tuned adapters across teams. Most get little traffic, and a few are hot.
- Training jobs are batch and can be preempted. Inference is latency-sensitive and can't be.

## 2. Requirements and SLOs
**Functional:** dataset upload and versioning, fine-tune jobs (LoRA/QLoRA), an eval suite per job, model registry, deploy to an endpoint, canary and rollback, usage and cost per team.

| SLO | Target |
|---|---|
| Inference TTFT | p95 ≤ 500 ms. Throughput SLO per endpoint |
| Inference availability | 99.9% |
| GPU utilization | ≥ 70% fleet-wide (the economic SLO) |
| Training job queue wait | p90 ≤ 2 h for standard priority |
| Rollout safety | No promotion without passing evals. Automatic rollback on regression |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Inference | 5k requests/s peak across all adapters |
| Adapters | 300 × ~100 MB LoRA = 30 GB, which **fits alongside one base model per GPU group** |
| Dedicated-deployment approach | 300 models × 1 GPU each = 300 GPUs mostly idle. **Not viable** |
| Multi-LoRA serving | One base model + hot-swapped adapters → ~10–20× fewer GPUs |
| Training | ~150 jobs/day, 1–8 GPUs × 1–10 h |

## 4. Architecture
```mermaid
flowchart TB
  subgraph Control Plane
    UI[Portal / API] --> DS[(Dataset Registry<br/>versioned, object storage)]
    UI --> JOB[Job Service]
    UI --> REG[(Model Registry:<br/>base, adapters, eval results, lineage)]
    UI --> DEP[Deployment Service:<br/>canary, traffic split]
  end
  subgraph GPU Fleet - Kubernetes
    SCHED[GPU Scheduler: priority queues,<br/>gang scheduling, preemption, bin-packing]
    JOB --> SCHED
    SCHED --> TRN[Training Pods: LoRA fine-tune,<br/>checkpoint every N steps]
    SCHED --> INF[Inference Pods: vLLM-style engine,<br/>multi-LoRA, continuous batching]
  end
  TRN --> CK[(Checkpoints)] --> EVAL[Eval Runner] --> REG
  GW[Inference Gateway - project 18] --> RTR[Adapter-aware Router] --> INF
  INF --> AC[Adapter Cache: GPU ↔ CPU ↔ object storage]
  INF --> MET[(Metrics: tokens/s, queue, KV-cache use)]
  MET --> AS[Autoscaler]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| GPU scheduler | Gang scheduling (all 8 GPUs or none), priority classes (inference > interactive training > batch), **preemption of batch training with checkpoint resume**, topology-aware placement (NVLink) |
| Training pods | Data streamed from object storage. Checkpoints every N steps so preemption loses minutes, not hours |
| Eval runner | Task-specific benchmarks, regression vs base model, safety and toxicity tests, LLM-as-judge on held-out prompts. Results attached in the registry |
| Inference engine | Continuous batching, paged KV cache, **multi-LoRA**: many adapters on one base model in a single batch |
| Adapter-aware router | Routes requests to replicas that already have the adapter loaded (cache affinity), and falls back to load-on-demand |
| Autoscaler | Scales on queue depth and KV-cache use, not CPU. Pre-warms ahead of predictable daily peaks |

## 6. Critical flow: fine-tune → eval → canary
<!-- archify:24-finetune-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/24-finetune-flow-dark.svg">
  <img src="../diagrams/svg/24-finetune-flow-light.svg" alt="Fine-tune → eval → canary: Fine-tune job → GPUs scheduled → Train → Register adapter → Eval → Canary 5% → Ramp up">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Team->>JobSvc: fine-tune(base, dataset@v3, config)
  JobSvc->>Scheduler: gang request 4×GPU (batch priority)
  Scheduler->>Training: run; checkpoint every 500 steps
  Note over Scheduler,Training: inference spike → preempt, resume later
  Training->>Registry: adapter@v7 + lineage (data, code, config)
  Registry->>Eval: run suites
  Eval-->>Registry: pass (no regression > 2%)
  Team->>Deploy: promote adapter@v7 (canary 5%)
  Deploy->>Router: split traffic v6:95 / v7:5
  Deploy->>Deploy: watch quality + latency metrics → ramp or auto-rollback
```

</details>
<!-- /archify:24-finetune-flow -->

## 7. Deep dives
1. **Utilization vs latency.** Inference needs headroom and training wants every free GPU. Batch training fills idle inference capacity at night and is preempted during peaks, with checkpointing making preemption cheap.
2. **Multi-LoRA serving economics.** One base model in GPU memory with adapters swapped in and out through an LRU across GPU → CPU → storage. Cold-adapter latency (~1–3 s to load) is the trade-off. Hot adapters are pinned.
3. **Reproducibility and lineage.** Every model records dataset version + code commit + config + base model hash. This is required for audits, debugging regressions, and removing data on deletion requests (retrain without that data).
4. **Online quality signals.** Offline evals aren't enough. The canary compares user feedback, task success and refusal rate between versions, with statistical significance checks before ramping.

## 8. Data and consistency
| Data | Store |
|---|---|
| Datasets | Object storage, immutable versions, manifest + hash |
| Checkpoints, adapters | Object storage, registry metadata in Postgres |
| Job and deployment state | Postgres (strong) + Kubernetes as the execution layer |
| Metrics | Prometheus (live) → long-term warehouse (cost and chargeback) |

## 9. Failure modes
| Failure | Mitigation |
|---|---|
| GPU node failure mid-training | Resume from the last checkpoint on another node |
| Out-of-memory from KV cache under load | Admission control, max batch tokens, queue + 429 with Retry-After |
| A bad adapter passes evals but fails in production | Canary metrics trigger automatic rollback. The old version stays loaded |
| One team's job starves others | Per-team GPU quotas, fair-share scheduling |
| Region GPU shortage | Burst to a second cloud or region for batch only. Inference capacity is reserved |

## 10. Security
- Tenant datasets and adapters are isolated (per-team buckets, encryption keys). An adapter can only be served to its owner's keys.
- Training data scanned for PII and secrets before training, with an opt-in policy for customer data.
- Model weights treated as sensitive assets: signed artifacts, access-logged downloads.

## 11. Evolution path
- **v1:** a managed provider's fine-tuning API, plus an eval harness and registry (learn the workflow without GPUs).
- **v2:** self-hosted inference for open models with multi-LoRA. Training on a reserved pool.
- **v3:** a unified GPU scheduler with preemption, canary rollouts, chargeback, multi-cloud burst.

## 12. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| LoRA adapters | Full fine-tunes | 100 MB vs 100+ GB per model, multi-tenant serving on a shared base |
| Shared fleet with preemption | Separate training and inference fleets | Utilization: GPUs are the largest cost |
| Eval-gated promotion | Manual sign-off | Consistent, auditable, fast |

## Real-world use cases
- Companies fine-tuning a model for their support tone or domain
- Classification and extraction models cheaper than large LLMs
- AI startups serving many customer-specific adapters
- Internal ML platforms sharing GPU budgets

## How to implement it for real
- Start: a managed fine-tuning API plus your own eval harness and model registry. Optionally serve an open-weight model with vLLM on a rented GPU
- MVP: dataset versioning → fine-tune job → eval gate → canary deployment with traffic split
- Show it off: a fine-tuned small model beating a base model on your task at lower cost per call

## 13. Questions a senior interviewer will ask
- How do you get GPU utilization from 35% to 70% without hurting inference latency?
- 300 adapters, 5k RPS, skewed traffic: how many GPUs do you need, and how did you compute it?
- How would you make sure a model never served a deleted user's data?
