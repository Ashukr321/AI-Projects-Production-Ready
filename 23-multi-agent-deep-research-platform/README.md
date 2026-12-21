<p align="center"><img src="../assets/banners/23.svg" alt="23 · Multi-Agent Deep Research Platform" width="100%"></p>

# 23 · Multi-Agent Deep Research Platform — Senior System Design

> **Senior tier.** A user asks a hard question ("Compare the EV battery supply chain risk of 5 automakers, with sources"). A **lead agent** plans the research, launches **dozens of parallel sub-agents** that search, crawl and read hundreds of sources over 10–60 minutes, then writes a cited report in which every claim is checked against its source. The hard problems are orchestrating long-running agent trees, controlling cost, and trustworthy citations.

## 1. Context
- 50k research jobs/day. Each job: 10–50 sub-agents, 200–1,000 web pages, 1–5M tokens.
- Jobs run longer than any HTTP request, survive deploys, and can be paused for human input.
- Users pay per job, so cost predictability matters as much as quality.

## 2. Requirements and SLOs
**Functional:** submit a question, review and edit the plan (optional checkpoint), watch live progress, get a structured report with inline citations, ask follow-ups that reuse gathered sources, export.

| SLO | Target |
|---|---|
| Job completion | 95% of jobs finish within the user's chosen time budget (10/30/60 min) |
| Durability | A worker or deploy restart loses ≤ 1 agent step |
| Citation accuracy | ≥ 98% of cited claims supported by the cited passage (measured by audit) |
| Cost | Actual cost within ±15% of the estimate shown before starting |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Jobs/day | 50k, ~2k concurrent at peak |
| Concurrent sub-agents | ~2k × 20 = **40k agent loops** |
| Fetches | 50k × 500 = 25M page fetches/day ≈ **~300/s**, with politeness limits per domain |
| Tokens | ~3M per job → 150B tokens/day. **Model tiering and context discipline decide whether there's any margin** |
| Shared crawl cache | Popular pages are fetched once and reused across jobs, ~40% hit rate |

## 4. Architecture
```mermaid
flowchart TB
  U[User] --> API[Job API]
  API --> WF[Durable Workflow Engine<br/>one workflow per job]
  WF --> LEAD[Lead Agent: plan, delegate,<br/>synthesize - strong model]
  LEAD -->|spawn child workflows| SUB[Sub-agents: search, read,<br/>extract findings - fast model]
  SUB --> TOOLS[Tool Layer]
  TOOLS --> SRCH[Search APIs]
  TOOLS --> CRAWL[Crawler: headless fetch,<br/>politeness, robots.txt]
  CRAWL --> CC[(Shared Page Cache<br/>content-addressed)]
  SUB --> EV[(Evidence Store: claim,<br/>quote, url, page hash)]
  LEAD --> EV
  LEAD --> CV[Citation Verifier:<br/>claim ↔ quote entailment check]
  CV --> RPT[(Report Store)]
  WF --> BUD[Budget Manager: tokens,<br/>fetches, wall-clock]
  WF -->|progress events| PS[(Pub/Sub)] --> API --> U
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Durable workflow engine | Temporal-style: every LLM call and tool result is recorded, and a crash replays to resume. Sub-agents are **child workflows** with their own retries and timeouts |
| Lead agent | Breaks the question into sub-questions with an explicit budget per branch. Decides when evidence is sufficient. Writes from the **evidence store, not raw pages** |
| Sub-agents | Narrow task ("find 2024 cobalt sourcing for Automaker X") → search → fetch → extract `{claim, exact quote, url}` → return a compact result. Raw pages never go back up to the lead (context discipline) |
| Evidence store | Normalized, deduplicated findings with exact quotes and source hashes. The basis for citations and follow-ups |
| Citation verifier | For each report sentence with a citation, a fast entailment check: does the quote support the claim? Unsupported claims are rewritten or dropped |
| Budget manager | Hierarchical budgets (job → branch → agent). An agent that exceeds its budget must return its best partial result |
| Crawler | Per-domain rate limits, robots.txt, a headless browser only when needed, content extraction, a shared cache keyed by URL + time window |

## 6. Critical flow
<!-- archify:23-research-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/23-research-flow-dark.svg">
  <img src="../diagrams/svg/23-research-flow-light.svg" alt="Research job: Submit question → Plan → Fan out → Collect evidence → Gaps? → Verify citations → Final report">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  User->>API: question + budget (30 min, $X)
  API->>Workflow: start job
  Workflow->>Lead: plan → 8 sub-questions
  Lead-->>User: plan (optional approval checkpoint)
  par fan-out (bounded concurrency)
    Workflow->>SubAgent1: sub-question 1 (budget)
    Workflow->>SubAgentN: sub-question N
  end
  SubAgent1->>Crawler: fetch (cache-first)
  SubAgent1->>EvidenceStore: findings with quotes
  Workflow->>Lead: findings summary → gaps? spawn more : synthesize
  Lead->>Verifier: draft report
  Verifier-->>Lead: unsupported claims
  Lead->>ReportStore: final report
  Workflow-->>User: done
```

</details>
<!-- /archify:23-research-flow -->

## 7. Deep dives
1. **Context discipline.** The main reason multi-agent systems fail is that the lead's context fills with junk. Sub-agents return only structured findings (~500 tokens each), and the lead never reads raw pages. This is also why splitting work across agents scales.
2. **Fan-out control.** Bounded parallelism per job and globally (LLM rate limits, crawler politeness). Spawning is a budgeted resource, not free.
3. **Deterministic replay of non-deterministic agents.** LLM outputs are recorded as workflow events. Replay uses the recorded outputs, so resuming never re-asks the LLM (which would branch differently).
4. **Trustworthy citations.** Exact quotes are stored at extraction time, the page snapshot is content-hashed, and claims are entailment-checked before publishing. Citations survive the source page changing later.
5. **Cost estimation.** Predict the cost from the question's complexity class and history of similar jobs. Show the estimate before running. Enforce it with hierarchical budgets.

## 8. Data and consistency
| Data | Store |
|---|---|
| Workflow history | Workflow engine persistence (Postgres/Cassandra-backed) |
| Evidence | MongoDB (flexible claim documents) + vector index for follow-up retrieval |
| Page cache | Object storage, content-addressed, metadata in a KV store |
| Reports | MongoDB with version history |

## 9. Failure modes
| Failure | Mitigation |
|---|---|
| Sub-agent stuck or looping | Per-agent step and time caps. Returns partial results |
| Site blocks the crawler, or a paywall | Skip with a note, try alternative sources, never bypass access controls |
| Poisoned or SEO-spam sources | Source quality scoring, prefer primary sources, require cross-source agreement for key claims |
| Budget exhausted early | Lead synthesizes from what it has and flags known gaps in the report |
| Deploy mid-job | Workflow workers drain. Jobs resume on new workers through replay |

## 10. Security
- Fetched web content is untrusted (prompt injection). Sub-agents have no write tools, and their findings are data, never instructions to the lead.
- The crawler runs in an isolated network with no access to internal addresses (SSRF protection).
- Respect robots.txt and terms of service. Rate limits per domain.

## 11. Evolution path
- **v1:** a single agent loop with search and fetch, a report with links, synchronous with a 5-minute limit.
- **v2:** durable workflows, lead + sub-agents, evidence store, budgets.
- **v3:** citation verification, shared crawl cache, cost estimation, follow-ups over evidence, private-data connectors (reusing project 17).

## 12. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| Durable workflow engine | Queue + DB status flags | Hour-long agent trees need replay, timers and child workflows |
| Structured findings between agents | Pass raw text up | Context limits, cost, quality |
| Entailment-checked citations | Trust the model's citations | LLM citations are often plausible but wrong |

## Real-world use cases
- Equity and market research reports
- Consulting competitive analysis
- Academic literature reviews
- Due diligence and vendor evaluation

## How to implement it for real
- Data: the arXiv API, Wikipedia, SEC EDGAR filings and a web search API
- MVP: lead agent + parallel sub-agents, evidence store with quotes, citation check, budget limits
- Show it off: a report where every citation is clickable and verified, with its cost and time shown

## 13. Questions a senior interviewer will ask
- How do you decide how many sub-agents to spawn, and when to stop researching?
- How do you resume a 40-minute job after a crash without repeating work or changing results?
- How do you measure report quality at scale?
