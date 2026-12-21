# AI Projects – Production Ready (System Design Edition)

Sixteen AI products for a MERN developer, each written as a **system design**: requirements, capacity estimation, high-level architecture, request flows, deep dives, data model, scaling, reliability, security and trade-offs. They go from easiest to hardest, and later designs reuse earlier ones.

| # | Project | Core system-design topics |
|---|---|---|
| 01 | [AI Resume ↔ Job Matcher](01-ai-resume-job-matcher/README.md) | Async jobs + SSE, content-hash caching, deterministic scoring vs LLM |
| 02 | [Chat With Your Docs (RAG)](02-chat-with-docs-rag/README.md) | Ingestion vs query path, vector index sharding, hybrid retrieval, tenant isolation |
| 03 | [AI Customer Support Agent](03-ai-support-agent/README.md) | WebSocket scaling, agent loop, authz in tools, human handoff |
| 04 | [AI Code Review Bot](04-ai-code-review-bot/README.md) | Webhook ingestion, fan-out/aggregate, idempotency, third-party rate limits |
| 05 | [AI Meeting Summarizer](05-ai-meeting-summarizer/README.md) | Large file uploads, event-driven DAG pipeline, map-reduce summarization |
| 06 | [AI Interview Coach](06-ai-interview-coach/README.md) | Real-time stateful sessions, multi-agent orchestration, LLM-as-judge |
| 07 | [AI Analytics Copilot](07-ai-analytics-copilot/README.md) | Text-to-query, schema retrieval, sandboxed execution, defense in depth |
| 08 | [AI Content Moderation](08-ai-content-moderation/README.md) | Cascade architecture, high throughput, human review queues, policy as data |
| 09 | [Semantic Search & Recommendations](09-ai-semantic-search-recommendations/README.md) | Retrieve-then-rank, offline LLM enrichment, feature store, A/B testing |
| 10 | [Invoice & Receipt Extractor](10-ai-invoice-receipt-extractor/README.md) | Document AI, validation gates, human-in-the-loop, outbox sync |
| 11 | [Social Content Studio](11-ai-social-content-studio/README.md) | Distributed scheduler, exactly-once publishing, OAuth token lifecycle |
| 12 | [AI Email Assistant](12-ai-email-assistant/README.md) | Push + delta sync, per-mailbox ordering, privacy-first storage |
| 13 | [Personalized Tutor](13-ai-personalized-tutor/README.md) | Batch content generation + verification, spaced repetition, mastery model |
| 14 | [Workflow Automation Builder](14-ai-workflow-automation-builder/README.md) | Durable execution engine, event sourcing, multi-tenant fairness |
| 15 | [LLM Observability Platform](15-llm-observability-platform/README.md) | Write-heavy ingestion, streams, columnar analytics, prompt release gating |
| 16 | [AI Travel Planner Agent](16-ai-travel-planner-agent/README.md) | Multi-tool agent, third-party API budgets + caching, constraint checking |

---

## Shared building block: LLM Provider Layer (OpenAI + Anthropic)

Every project calls AI through **one internal LLM gateway module**, never the SDKs directly. That way the model can be swapped per task, a second provider can take over in an outage, and cost is tracked in one place.

```mermaid
flowchart LR
  SVC[Any service / worker] --> GW[LLM Gateway module]
  GW --> RT{Router<br/>task → provider/model}
  RT -->|chat, reasoning, tool calling| ANT[Anthropic API<br/>Claude]
  RT -->|embeddings, speech-to-text| OAI[OpenAI API]
  RT -.fallback on 429/5xx.-> OAI
  RT -.fallback on 429/5xx.-> ANT
  GW --> MET[(Usage log: tokens, cost, latency per user/task)]
  GW --> CACHE[(Response cache)]
```

**Gateway responsibilities**
- One interface: `chat()`, `chatStream()`, `embed()`, `transcribe()`.
- Route by task, not by caller, so a provider can change without touching services.
- Timeouts, retries with backoff, and a circuit breaker per provider.
- Output validation against a JSON schema (Zod), with one retry on failure.
- Token and cost metering per user, used for quotas and billing.

**Which provider does what**
| Task | Provider | Why |
|---|---|---|
| Chat, reasoning, rewriting, tool calling, agents | **Anthropic** – `claude-sonnet-5-5` | Strong reasoning and tool use |
| Cheap classification / extraction | **Anthropic** – `claude-haiku-5-5` | Fast and low cost |
| Embeddings (RAG, skill matching) | **OpenAI** embeddings model | Anthropic has no embeddings API |
| Speech-to-text (project 05, voice in 06) | **OpenAI** transcription (Whisper family) | Anthropic has no speech API |
| Image generation (11), moderation classifier (08) | **OpenAI** image / moderation APIs | Not offered by Anthropic |
| Fallback chat model | **OpenAI** chat model | Keeps the product up during an Anthropic outage |

> Check each provider's current model list before building. OpenAI model names change often, and the gateway config is the only place they live.

| Project | Anthropic used for | OpenAI used for |
|---|---|---|
| 01 Resume Matcher | Extraction (Haiku), bullet rewrite (Sonnet) | Skill embeddings |
| 02 RAG | Query rewrite, answer generation | Chunk + query embeddings |
| 03 Support Agent | Agent loop + tool calling, intent classifier | KB embeddings |
| 04 Code Review | File review | — (optional fallback) |
| 05 Meeting Summarizer | Map-reduce summary, chat | Transcription, transcript embeddings |
| 06 Interview Coach | Interviewer, evaluator, coach | Voice transcription (optional) |
| 07 Analytics Copilot | Query generation, repair, narrative | Schema embeddings |
| 08 Content Moderation | Grey-zone policy judge, image review (vision) | Moderation endpoint (L2 classifier) |
| 09 Search & Recs | Offline product enrichment, query parsing | Product + query embeddings |
| 10 Invoice Extractor | Vision extraction, categorization | Fallback extraction |
| 11 Social Studio | Post generation, claims check | Image generation, voice embeddings |
| 12 Email Assistant | Triage (Haiku), drafts (Sonnet) | — (optional fallback) |
| 13 Tutor | Concept graph, question gen, tutor chat, grading | Independent verifier model, material embeddings |
| 14 Workflow Builder | NL→workflow, AI step nodes | AI step nodes (user's choice per step) |
| 15 LLM Observability | Judge models for evals | Judge models for evals (and both are *traced*) |
| 16 Travel Planner | Agent planning + tool calling | — (optional fallback) |

**Accounts and keys (you do this once)**
1. Create an Anthropic Console account at console.anthropic.com. Add billing, create an API key and set a monthly spend limit.
2. Create an OpenAI Platform account at platform.openai.com. Add billing, create an API key and set a usage limit.
3. Keep the keys only in server-side environment variables. Never put them in the React client or in git:
   ```
   ANTHROPIC_API_KEY=...
   OPENAI_API_KEY=...
   ```
4. Use separate keys for dev and prod, so you can rotate or revoke them independently.

## Suggested order
01 → 02 → 03 covers the core of most AI-engineering interviews: structured output, RAG and agents. Then 04–06 add distributed-systems depth. 07–16 are each built around one classic system-design topic, so pick the ones that match the roles you're targeting.
