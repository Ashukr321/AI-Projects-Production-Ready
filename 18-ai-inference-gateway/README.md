<p align="center"><img src="../assets/banners/18.svg" alt="18 · Company-wide AI Inference Gateway" width="100%"></p>

# 18 · Company-wide AI Inference Gateway — Senior System Design

> **Senior tier.** Every team in a 2,000-engineer company wants to call LLMs. This is the **platform team's** product: one gateway in the request path of all AI traffic. It provides multi-provider routing, failover, quotas, cost attribution, semantic caching, PII protection and streaming, at **20k requests/s** with very little added latency.

## 1. Context
- 150 internal services call OpenAI, Anthropic and self-hosted models directly, with keys pasted in env files and no visibility into cost.
- Provider outages take down product features. Finance can't attribute a $1M/month AI bill to teams.
- Security needs to stop customer PII from leaving to unapproved providers.

## 2. Requirements and SLOs
**Functional:** an OpenAI- and Anthropic-compatible API, virtual keys per team, routing policies (model aliases like `smart`, `fast`), failover, budgets and rate limits, PII detection and redaction, a semantic cache, streaming, usage export.

| SLO | Target |
|---|---|
| Added latency (non-streaming) | p99 ≤ 15 ms overhead |
| Time-to-first-token overhead (streaming) | p99 ≤ 25 ms |
| Availability | **99.99%**: the gateway must be more reliable than any single provider |
| Quota accuracy | Overrun ≤ 1% of the budget |
| Cost attribution | 100% of tokens attributed to team, service and feature |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Peak RPS | 20k requests/s, 60% streaming |
| Concurrent streams | 20k × 0.6 × ~8 s avg duration ≈ **~100k open connections** |
| Usage events | 20k/s → ~1.7B/day into the metering pipeline |
| Semantic cache | A 15% hit rate on $1M/month saves ~$150k/month. **That pays for the whole platform team** |
| Gateway fleet | ~5k streams per instance (memory-bound) → ~25 instances/region + headroom |

## 4. Architecture
```mermaid
flowchart LR
  SVC[Internal services] -->|virtual key| LB[L7 Load Balancer]
  LB --> GW[Gateway nodes - stateless<br/>async I/O, streaming proxy]
  GW --> AUTH[Key → team/policy<br/>local cache, pushed config]
  GW --> RL[(Redis cluster: rate limits,<br/>budget counters)]
  GW --> PII[PII Detector - in-process<br/>regex + small NER model]
  GW --> SC[(Semantic Cache:<br/>vector index + response store)]
  GW --> RT[Router: policy → provider/model<br/>health scores, circuit breakers]
  RT --> P1[Anthropic]
  RT --> P2[OpenAI]
  RT --> P3[Self-hosted vLLM cluster]
  GW -->|async usage events| K[(Kafka)]
  K --> MET[Metering → ClickHouse]
  MET --> FIN[Chargeback reports]
  CP[Control Plane: policies, keys, budgets] -->|push config| GW
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Streaming proxy | Pass SSE chunks through without buffering, count tokens as they stream, handle client disconnects (cancel upstream to stop paying) |
| Router | Resolves model aliases, filters by policy (data classification → allowed providers), picks by health score and price, retries **only before the first token** |
| Rate limits and budgets | Redis token buckets per key. Budget counters are pre-debited by an estimate and reconciled with actual usage |
| Semantic cache | Embed the normalized prompt and run a nearest-neighbor search. Hit only when similarity ≥ threshold **and** model and parameters match **and** temperature = 0. Opt-in per route |
| PII guard | Detect → block / redact / allow depending on the provider's data agreement. Runs in-process for latency |
| Control plane | Config is pushed (watch/stream) to the gateways, so the request path never calls the control plane |

## 6. Critical flow: failover during streaming
<!-- archify:18-failover-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/18-failover-flow-dark.svg">
  <img src="../diagrams/svg/18-failover-flow-light.svg" alt="Failover during streaming: Request → Auth + limits → Route → Anthropic → OpenAI fallback → Stream → Usage event">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Service->>Gateway: POST /v1/messages (stream, model=smart)
  Gateway->>Gateway: auth (local), rate limit (Redis), PII scan
  Gateway->>Router: smart → anthropic/claude-sonnet-5-5
  Router->>Anthropic: request
  Anthropic-->>Router: 529 overloaded (before first byte)
  Router->>OpenAI: retry on fallback (policy allows)
  OpenAI-->>Gateway: stream chunks
  Gateway-->>Service: normalized stream chunks
  Gateway->>Kafka: usage event (tokens, cost, team, fallback=true)
```

</details>
<!-- /archify:18-failover-flow -->

## 7. Deep dives
1. **Streaming retries.** Once tokens have reached the client you can't silently switch provider. Only retry before the first byte. After that, emit an error event and let the client decide.
2. **Distributed rate limiting at 20k RPS.** Redis Lua token buckets with local in-memory pre-allocation (each node takes 100 tokens at a time) to cut Redis round-trips. If Redis is unreachable, fail open with local limits and alert.
3. **Budget accuracy vs latency.** Exact token counts are only known after the response. Pre-debit `max_tokens × price`, then refund the difference. The bounded overrun is the accepted trade-off.
4. **Normalizing provider APIs.** Each provider formats tool calls, stop reasons and usage fields differently. A canonical internal schema plus adapters, with contract tests against recorded fixtures.

## 8. Data and consistency
| Data | Store | Notes |
|---|---|---|
| Policies, keys | Postgres (control plane), pushed to gateway memory | Strong in the control plane. Gateways are eventually consistent within seconds |
| Rate and budget counters | Redis cluster | Approximate, then reconciled |
| Usage events | Kafka → ClickHouse | At-least-once, deduplicated by request id |
| Cache | Vector index + KV with a TTL | Tenant- and team-scoped. Never cross-team |

## 9. Multi-region
- Active-active per region. Services call their local gateway, and provider endpoints are chosen per region.
- Budgets are global, so regional counters are periodically aggregated, accepting a small overrun window.

## 10. Failure modes
| Failure | Mitigation |
|---|---|
| A provider is degraded (slow, not failing) | Latency-based health score, shift traffic gradually, circuit breaker |
| Gateway node out of memory from many streams | Connection limits per node, backpressure, autoscale on open streams, not CPU |
| Redis down | Fail open with local limits, alert, budgets reconciled afterwards |
| Bad config push (all traffic to a dead model) | Validated config, staged rollout, instant rollback to the last known good version |
| Semantic cache returns a wrong answer | Strict thresholds, opt-in per route, cache key includes the system prompt hash, kill switch |

## 11. Security
- Provider keys exist only in the gateway (vault). Services only hold revocable virtual keys.
- Data classification decides allowed providers ("restricted data → self-hosted only").
- Prompt and response logging is off by default, with sampled and redacted logging per policy.

## 12. Evolution path
- **v1:** a pass-through proxy with virtual keys, usage metering and a dashboard. Value on day one is cost visibility.
- **v2:** routing aliases, failover, budgets, PII guard.
- **v3:** semantic cache, self-hosted model pool with autoscaling, prompt caching optimizations, eval-gated model upgrades.

## 13. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| Central gateway | SDK library in every service | Central policy enforcement, one place to rotate keys, any language |
| Push config | Look up config per request | No control-plane dependency in the hot path |
| Approximate budgets | Strictly consistent counters | Strict counters add latency. A 1% overrun is acceptable |

## Real-world use cases
- Platform teams at companies using several LLM vendors
- Startups that need cost attribution per customer or feature
- Regulated companies enforcing "no PII to vendor X"
- Anyone who wants failover when a provider has an outage

## How to implement it for real
- Data: route all your own projects' LLM calls through it
- MVP: Express streaming proxy with virtual keys, Redis rate limits, Anthropic → OpenAI failover, usage metering
- Show it off: load test numbers (added p99 latency), and a live failover demo

## 14. Questions a senior interviewer will ask
- How do you make sure the gateway doesn't become the single point of failure for every AI feature?
- How do you migrate 150 services onto it without a big-bang cutover? (Compatible API, gradual env-var flip, shadow metering.)
- How do you measure that the semantic cache isn't serving wrong answers?
