<p align="center"><img src="../assets/banners/15.svg" alt="15 · LLM Observability Platform" width="100%"></p>

# 15 · LLM Observability & Prompt Management Platform — System Design

## 1. Problem
Teams shipping LLM features can't see what their prompts are doing: cost per feature, latency, failures, bad outputs, regressions after a prompt change. This platform gives them a lightweight SDK that records every LLM call as a trace, a dashboard for cost and quality, versioned prompt management, and eval runs that gate prompt releases.

## 2. Requirements
**Functional**
- An SDK (Node and Python) that wraps OpenAI and Anthropic calls and sends traces: prompt, response, tokens, latency, cost, user and feature tags.
- Trace explorer, cost and latency dashboards, alerts.
- Prompt registry: versions, environments (dev → prod), fetched at runtime.
- Evals: datasets, LLM-as-judge and rule scorers, comparing prompt versions.

**Non-functional**
- **The SDK must never slow down or break the customer's app:** asynchronous, batched, fail-silent.
- Ingest at high write volume. Dashboards query in under 2 s.
- Tenant isolation. PII redaction options. Configurable retention.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Customers | 3k | |
| Traced LLM calls | 1B/month | **~400/s avg, ~5k/s peak** |
| Trace size | ~8 KB (prompt + completion) | **~8 TB/month** of payloads |
| Dashboard queries | Aggregations over billions of rows | Needs a **columnar** store, not MongoDB |

**Takeaway:** a write-heavy, append-only analytics workload. Store metrics in a columnar database and large payloads in object storage.

## 4. High-level architecture
```mermaid
flowchart LR
  APP[Customer App + SDK<br/>async batch buffer] -->|HTTPS batch| ING[Ingestion API<br/>auth, validate, 202]
  ING --> K[(Stream: Kafka / Redpanda)]
  K --> PROC[Processors: cost calc,<br/>PII redaction, enrichment]
  PROC --> CH[(ClickHouse: spans, metrics)]
  PROC --> OBJ[(Object Storage: full payloads)]
  PROC --> ALR[Alert Evaluator]
  UI[Dashboard] --> QAPI[Query API] --> CH
  QAPI --> OBJ
  APP -->|get prompt v| PR[Prompt Registry API + CDN cache]
  PR --> DB[(MongoDB: prompts, datasets, evals, users)]
  EV[Eval Runner] --> LLM[LLM Gateway: judge models]
  EV --> DB & CH
```

## 5. Core components
| Component | Responsibility |
|---|---|
| SDK | Wraps provider clients. Buffers spans in memory and flushes every 1 s or 100 spans. Drops data on overflow rather than blocking. Gzip |
| Ingestion API | Authenticates by project key, validates the schema, writes to the stream, returns 202. Stateless and horizontally scaled |
| Stream processors | Cost from a price table (model → $/token), regex and NER-based PII redaction, sampling of payload storage per plan |
| ClickHouse | Spans table partitioned by day and ordered by `(projectId, ts)`. Materialized views for hourly cost and latency rollups |
| Prompt registry | Versioned prompts with labels (`prod`, `staging`). The SDK caches them locally with a TTL, so the registry going down doesn't break apps |
| Eval runner | Runs dataset × prompt version, scores with LLM-judge and rule scorers, compares with the baseline. Can block a "promote to prod" |

## 6. Ingestion flow
<!-- archify:15-ingestion-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/15-ingestion-flow-dark.svg">
  <img src="../diagrams/svg/15-ingestion-flow-light.svg" alt="Ingestion flow: LLM call → Provider → Buffer span → Batch POST → Stream → Stored">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  App->>SDK: client.messages.create(...)
  SDK->>Provider: real call (unchanged path)
  Provider-->>App: response
  SDK->>Buffer: span (non-blocking)
  Buffer->>Ingest: batch POST every 1s
  Ingest->>Stream: produce
  Processor->>ClickHouse: insert batch
  Processor->>ObjectStore: payload (if sampled)
```

</details>
<!-- /archify:15-ingestion-flow -->

## 7. Deep dives
- **Zero-impact SDK:** the customer's LLM call never waits for tracing. Bounded buffer, background flush, fail-silent, flush on shutdown.
- **Storage split:** small queryable columns (tokens, cost, latency, model, tags) go to ClickHouse. Large text goes to object storage, referenced by key. Rollups make dashboards fast.
- **Prompt release safety:** a new version must pass evals against the baseline, with no regression above X%, before it can be labeled `prod`. Rollback is just moving the label.

## 8. Data model
- ClickHouse `spans {projectId, traceId, spanId, parentId, ts, model, provider, inTokens, outTokens, costUsd, latencyMs, status, tags Map, payloadKey}`
- MongoDB:
  - `prompts {projectId, name, versions[{v, template, model, params}], labels{prod: v}}`
  - `datasets {projectId, items[]}`
  - `eval_runs {promptVersion, datasetId, scores, verdict}`

## 9. Scaling and reliability
- The stream decouples ingestion from storage. A ClickHouse slowdown doesn't drop data, it just builds lag.
- Per-tenant ingest quotas, with backpressure as a 429 that the SDK obeys by sampling.
- Retention per plan uses ClickHouse TTL and object storage lifecycle rules.

## 10. Security
- Project API keys are hashed at rest and scoped to ingest-only or read.
- Optional client-side redaction in the SDK, so sensitive text never leaves the customer's app.
- Every query is filtered by `projectId` in the query layer, never left to the caller.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| ClickHouse | MongoDB / Postgres | Billions of rows of aggregations in milliseconds, with columnar compression |
| SDK wrapper | Proxy gateway | No extra network hop and no single point of failure in the customer's request path |
| Stream in the middle | Direct DB writes | Absorbs spikes, allows replay and adding new consumers |

## Real-world use cases
- Any team shipping LLM features that needs cost and quality visibility
- Startups controlling their AI spend per feature or customer
- Prompt engineers comparing prompt versions with evals
- Platform teams standardizing LLM usage

## How to implement it for real
- Data: your own projects 01–03, instrumented with your SDK
- MVP: Node SDK wrapper → ingest API → ClickHouse (or Mongo at first) → cost/latency dashboard + prompt registry
- Show it off: a dashboard of real traffic from your own apps, including a caught regression
