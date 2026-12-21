<p align="center"><img src="../assets/banners/31.svg" alt="31 · Long-term Memory Assistant" width="100%"></p>

# 31 · Memory RAG — Personal AI Assistant with Long-term Memory — Senior System Design

> **RAG pattern: Memory RAG (read and write).** Normal RAG reads from a fixed corpus. A memory assistant also **writes**: after each conversation it decides what is worth remembering ("user is vegetarian", "project deadline is 15 Jan", "prefers short answers"), updates or forgets outdated facts, and retrieves the right memories later. The corpus is the user's own life, and it changes constantly.

## 1. Context
- A consumer assistant with 1M users, each with months of conversations.
- Users expect it to remember preferences and facts, but also to **forget on request** and never mix their memories with someone else's.

## 2. Requirements and SLOs
**Functional:** automatic memory extraction, a memory viewer and editor, "forget X", contradiction handling ("I moved to Pune" replaces "lives in Delhi"), memory-aware answers, per-memory privacy controls.

| SLO | Target |
|---|---|
| Recall of relevant memories | ≥ 90% on a benchmark of memory-dependent questions |
| Wrong-memory rate (stale or contradicted fact used) | ≤ 1% |
| Forget latency | A deleted memory is never used again, effective immediately |
| Added latency | Memory retrieval ≤ 150 ms p95 |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Memories | 1M users × ~500 memories = 500M small records |
| Writes | Extraction after each conversation, run async with a small model |
| Reads | Every message → user-partitioned vector search (small per-user index, fast) |

## 4. Architecture
```mermaid
flowchart LR
  U[User] --> CHAT[Chat Service]
  CHAT --> MR[Memory Retriever:<br/>user-scoped vectors + recency + importance]
  MR --> MS[(Memory Store: facts, episodes,<br/>preferences - per user partition)]
  CHAT --> LLM[LLM with memories in context]
  CHAT -->|conversation ended| Q[(Queue)]
  Q --> EX[Memory Writer: extract candidates]
  EX --> RC[Reconciler: dedupe, update,<br/>contradiction → supersede]
  RC --> MS
  CRON[Consolidation job: summarize<br/>episodes → stable facts, decay] --> MS
  UI[Memory viewer: edit / forget] --> MS
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Memory types | **Semantic** facts ("allergic to peanuts"), **episodic** events ("discussed resume on 3 Dec"), **procedural** preferences ("answer in Hindi"). Different retention and ranking for each |
| Memory writer | Extracts candidate memories with an importance score. Skips small talk. Never stores sensitive categories (health, finance) without explicit consent |
| Reconciler | For each candidate, retrieve similar memories and have the LLM decide `ADD / UPDATE / SUPERSEDE / IGNORE`. Superseded facts are kept with `validTo` for audit but excluded from retrieval |
| Retriever | Score = similarity × importance × recency decay. Preferences are always included (small) |
| Consolidation | Nightly: compress old episodes into summaries and decay unimportant memories. Keeps the per-user store small and relevant |

## 6. Deep dives
1. **Forgetting is a hard requirement.** Delete from the vector index and the primary store synchronously, add the id to a tombstone set checked at retrieval, and purge caches. Undeletable derived summaries are regenerated.
2. **Contradictions over time.** Facts carry time validity. "Lives in Pune since Nov 2026" supersedes the earlier fact, and the answer uses the latest valid one.
3. **Isolation.** Partition by userId at the storage level (separate namespace), so a query bug can't return another user's memory.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Wrong memory extracted (misheard sarcasm) | Confidence threshold. Low-confidence memories go into "pending" until confirmed by repetition |
| Memory bloat | Consolidation, importance decay, a cap per type |
| Creepy recall (uses sensitive info unprompted) | Sensitivity tags. Only used when the topic is relevant and the user opted in |

## 8. Real-world use cases
- **Personal assistants:** ChatGPT-style "memory" features, AI companions, journaling apps.
- **Customer support:** remember a customer's setup and past issues across tickets (extends project 03).
- **Sales and CRM copilots:** remember each client's preferences, objections and last conversation.
- **Health coaching / fitness apps:** goals, injuries, diet preferences, with consent.
- **Ed-tech tutors:** remember what each student struggles with (extends project 13).

## 9. How to implement it for real
- **MVP:** a MERN chat app with per-user memory in MongoDB Atlas Vector Search (filter `userId`). A memory-writer BullMQ worker after each chat, and a memory viewer page with edit and delete.
- **Data:** your own conversations. Write 30 test dialogues with "memory questions" (e.g. "what's my diet?") as an eval set.
- **Show it off:** demo the contradiction flow ("moved city") and the "forget" button working instantly.

## 10. Questions a senior interviewer will ask
- How do you decide what is worth remembering?
- How do you guarantee a "forgotten" memory never shows up again?
- How do you handle facts that change over time?
