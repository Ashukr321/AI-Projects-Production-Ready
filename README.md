<p align="center"><img src="assets/banners/main.svg" alt="AI Projects – Production Ready" width="100%"></p>

# AI Projects – Production Ready (System Design Edition)

Thirty-four AI products for a MERN developer, each written as a **system design**: requirements, capacity estimation, high-level architecture, request flows, deep dives, data model, scaling, reliability, security and trade-offs. They go from easiest to hardest, and later designs reuse earlier ones.

<!-- archify:mindmap -->
## Project map

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="diagrams/svg/mindmap-dark.svg">
  <img src="diagrams/svg/mindmap-light.svg" alt="Map of all projects by tier">
</picture>

- **Foundation:** [01 AI Resume ↔ Job Matcher](01-ai-resume-job-matcher/README.md) · [02 Chat With Your Docs (RAG)](02-chat-with-docs-rag/README.md) · [03 AI Customer Support Agent](03-ai-support-agent/README.md) · [04 AI Code Review Bot](04-ai-code-review-bot/README.md) · [05 AI Meeting Summarizer](05-ai-meeting-summarizer/README.md) · [06 AI Interview Coach](06-ai-interview-coach/README.md) · [07 AI Analytics Copilot](07-ai-analytics-copilot/README.md) · [08 AI Content Moderation](08-ai-content-moderation/README.md) · [09 Semantic Search & Recommendations](09-ai-semantic-search-recommendations/README.md) · [10 Invoice & Receipt Extractor](10-ai-invoice-receipt-extractor/README.md) · [11 Social Content Studio](11-ai-social-content-studio/README.md) · [12 AI Email Assistant](12-ai-email-assistant/README.md) · [13 Personalized Tutor](13-ai-personalized-tutor/README.md) · [14 Workflow Automation Builder](14-ai-workflow-automation-builder/README.md) · [15 LLM Observability Platform](15-llm-observability-platform/README.md) · [16 AI Travel Planner Agent](16-ai-travel-planner-agent/README.md)
- **Senior / Staff:** [17 Enterprise Knowledge Platform](17-enterprise-knowledge-platform/README.md) · [18 Company-wide AI Inference Gateway](18-ai-inference-gateway/README.md) · [19 Real-time Voice AI Agent](19-realtime-voice-ai-agent/README.md) · [20 Autonomous Coding Agent Platform](20-autonomous-coding-agent-platform/README.md) · [21 Real-time Fraud & Risk Platform](21-realtime-fraud-detection/README.md) · [22 Collaborative AI Document Editor](22-collaborative-ai-document-editor/README.md) · [23 Multi-Agent Deep Research Platform](23-multi-agent-deep-research-platform/README.md) · [24 LLM Fine-tuning & Serving Platform](24-llm-finetuning-serving-platform/README.md)
- **RAG patterns:** [25 Legal Research Assistant](25-agentic-rag-legal-research/README.md) · [26 Company & Market Intelligence](26-graphrag-company-intelligence/README.md) · [27 Field Technician Assistant](27-multimodal-rag-technical-manuals/README.md) · [28 Codebase Assistant](28-code-rag-codebase-assistant/README.md) · [29 Financial News Copilot](29-realtime-rag-financial-news/README.md) · [30 Lecture Video Search](30-video-rag-lecture-search/README.md) · [31 Long-term Memory Assistant](31-long-term-memory-assistant/README.md) · [32 Clinical Guidelines Assistant](32-clinical-guidelines-rag/README.md) · [33 Citizen Services Helpdesk](33-multilingual-rag-citizen-services/README.md) · [34 RAGOps Platform](34-rag-evaluation-optimization-platform/README.md)
<!-- /archify:mindmap -->

## Projects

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

### Senior / Staff tier (17–24)
These go beyond "build the feature". Each one is designed the way a senior or staff engineer is expected to reason about it in interviews and design reviews:
- **SLOs** with numbers, and a **latency or cost budget** broken down per stage.
- **Control plane vs data plane**, multi-region and tenancy.
- **Failure-mode tables** (failure → detection → mitigation).
- A **v1 → v3 evolution path**: what to build first and why.
- **Key decisions with the rejected alternative**.
- **Questions a senior interviewer will ask**.

| # | Project | Hardest problems |
|---|---|---|
| 17 | [Enterprise Knowledge Platform](17-enterprise-knowledge-platform/README.md) | Permission-aware retrieval across 10+ SaaS sources, ACL freshness, 5B-vector index migration, data residency |
| 18 | [Company-wide AI Inference Gateway](18-ai-inference-gateway/README.md) | 20k RPS streaming proxy, ≤15 ms overhead, multi-provider failover, distributed quotas, semantic cache |
| 19 | [Real-time Voice AI Agent](19-realtime-voice-ai-agent/README.md) | Sub-900 ms voice-to-voice latency budget, barge-in, stateful call actors, phone-line failover, PCI |
| 20 | [Autonomous Coding Agent Platform](20-autonomous-coding-agent-platform/README.md) | microVM sandboxes for untrusted code, durable hour-long agents, egress/secret isolation, cost control |
| 21 | [Real-time Fraud & Risk Platform](21-realtime-fraud-detection/README.md) | 50 ms scoring at 30k TPS, streaming features, training/serving skew, label delay, LLM investigator |
| 22 | [Collaborative AI Document Editor](22-collaborative-ai-document-editor/README.md) | CRDTs, AI as a concurrent peer, stale-context suggestions, hot docs, split-brain fencing |
| 23 | [Multi-Agent Deep Research Platform](23-multi-agent-deep-research-platform/README.md) | Durable agent trees, fan-out budgets, context discipline, entailment-checked citations |
| 24 | [LLM Fine-tuning & Serving Platform](24-llm-finetuning-serving-platform/README.md) | GPU scheduling + preemption, multi-LoRA serving economics, eval-gated canary rollouts, lineage |

### RAG tier (25–34): one RAG pattern per project
Project 02 is basic RAG. Each of these is a different production RAG pattern, at senior depth, in a real industry:

| # | Project | RAG pattern | Real industry |
|---|---|---|---|
| 25 | [Legal Research Assistant](25-agentic-rag-legal-research/README.md) | **Agentic / multi-hop RAG** + citation graph | Law firms, compliance |
| 26 | [Company & Market Intelligence](26-graphrag-company-intelligence/README.md) | **GraphRAG** (knowledge graph + communities) | VC/PE, supply chain, KYC |
| 27 | [Field Technician Assistant](27-multimodal-rag-technical-manuals/README.md) | **Multimodal RAG** (tables, diagrams, photos) | Field service, manufacturing |
| 28 | [Codebase Assistant](28-code-rag-codebase-assistant/README.md) | **Code RAG** (AST chunks + symbol graph) | Engineering orgs |
| 29 | [Financial News Copilot](29-realtime-rag-financial-news/README.md) | **Streaming, time-aware RAG** | Brokerages, fintech |
| 30 | [Lecture Video Search](30-video-rag-lecture-search/README.md) | **Video RAG** (speech + on-screen + timestamps) | Ed-tech, media |
| 31 | [Long-term Memory Assistant](31-long-term-memory-assistant/README.md) | **Memory RAG** (read + write + forget) | Personal assistants, CRM |
| 32 | [Clinical Guidelines Assistant](32-clinical-guidelines-rag/README.md) | **High-assurance RAG** (abstain, verify, audit) | Hospitals, pharma, insurance |
| 33 | [Citizen Services Helpdesk](33-multilingual-rag-citizen-services/README.md) | **Multilingual / cross-lingual RAG** (Indian languages, WhatsApp) | Government, Bharat fintech |
| 34 | [RAGOps Platform](34-rag-evaluation-optimization-platform/README.md) | **RAG evaluation & optimization** | Any company running RAG |

### Every project ends with
- **Real-world use cases:** the actual businesses and apps where this system is used.
- **How to implement it for real:** public datasets and free APIs to start with, a buildable MVP scope, and what to demo to recruiters.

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
| 17 Knowledge Platform | Query rewrite, answers, rerank | Chunk embeddings |
| 18 Inference Gateway | Routed provider | Routed provider (+ self-hosted models) |
| 19 Voice Agent | Conversation LLM + tool calling | Streaming STT / TTS (or dedicated speech vendors) |
| 20 Coding Agent | Agent loop (strong model edits, fast model explores) | Code embeddings, fallback |
| 21 Fraud Platform | LLM investigator copilot (offline only) | Embeddings for case similarity |
| 22 AI Doc Editor | Rewrite / continue / doc-wide edits | Fallback |
| 23 Deep Research | Lead agent (strong), sub-agents (fast), verifier | Evidence embeddings |
| 24 Fine-tuning Platform | LLM-as-judge evals | Judge models; serves *open-weight* models itself |
| 25 Legal Research | Research agent, memo writer | Chunk embeddings |
| 26 GraphRAG | Entity/relation extraction, community summaries, answers | Embeddings |
| 27 Multimodal Manuals | Vision captions + multimodal answers | Text embeddings (image embeddings via a CLIP-style model) |
| 28 Code RAG | Answers, module summaries | Code embeddings |
| 29 Financial News | Time-aware answers, compliance check | Streaming embeddings |
| 30 Video RAG | Vision captions, chapters, answers | Transcription, embeddings |
| 31 Memory Assistant | Memory extraction + reconciliation, chat | Memory embeddings |
| 32 Clinical RAG | Quote-first answers, verifier | Embeddings |
| 33 Multilingual RAG | Answers in Indian languages | Multilingual embeddings (Indic STT/TTS from specialised providers) |
| 34 RAGOps | Judge models | Judge models (different family than the generator) |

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
01 → 02 → 03 covers the core of most AI-engineering interviews: structured output, RAG and agents. Then 04–06 add distributed-systems depth. 07–16 are each built around one classic system-design topic, so pick the ones that match the roles you're targeting. For senior roles, go deep on one or two of 17–24 rather than wide across many.

## Diagrams

The flow diagrams and the project map are built from short text files in [`diagrams/`](diagrams/README.md) with [Archify](https://github.com/tt-a1i/archify) (Apache-2.0). Its license and notice are in [`diagrams/svg/`](diagrams/svg/LICENSE). Each diagram has a "Text version" underneath. The architecture (component) diagrams stay in Mermaid.
