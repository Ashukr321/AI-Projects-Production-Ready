<p align="center"><img src="../assets/banners/02.svg" alt="02 · Chat With Your Docs (RAG)" width="100%"></p>

# 02 · Chat With Your Docs (RAG) — System Design

## 1. Problem
Teams upload documents (PDF, DOCX, URLs) into workspaces and ask questions about them in natural language. Answers must be grounded in those documents, cite their sources and stream in real time.

## 2. Requirements
**Functional**
- Create workspaces, upload documents and delete documents.
- Chat with streamed answers and clickable citations (document and page).
- Say "not found in your documents" instead of guessing.

**Non-functional**
- First token in under 1.5 s (p95). Full answer in under 8 s.
- A document is searchable within 2 minutes of upload.
- **Strict tenant isolation:** no answer may ever use another workspace's data.
- 99.9% availability for chat.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Workspaces | 50k | |
| Docs / workspace | 200, avg 30 pages | 300M pages total |
| Chunks | ~2 per page | **~600M chunks** |
| Vector size | 1024 dims × 4 B | 4 KB/chunk → **~2.4 TB of vectors** (+ text ~1 TB) |
| Queries | 200k DAU × 10 | 2M/day ≈ **23 QPS avg, ~200 QPS peak** |
| Ingestion | 100k new docs/day | ~3M pages/day to embed |

**Takeaway:** the vector index is the large, stateful part, so it is sharded by `workspaceId`. Ingestion is bursty and has to be queued.

## 4. High-level architecture
```mermaid
flowchart TB
  C[Client] --> GW[API Gateway: auth, rate limit]
  subgraph Write path - Ingestion
    GW --> UP[Upload Service] --> OBJ[(Object Storage)]
    UP --> Q[(Queue)]
    Q --> IW[Ingestion Workers: load → chunk → embed]
    IW --> EMB[Embedding API]
    IW --> VDB[(Vector + Text Index<br/>Mongo Atlas Vector Search)]
    IW --> META[(MongoDB metadata)]
  end
  subgraph Read path - Query
    GW --> CS[Chat Service]
    CS --> QR[Query Rewriter - LLM]
    CS --> RET[Retriever: vector + keyword → RRF → rerank]
    RET --> VDB
    CS --> LLM[LLM - streaming]
    CS --> META
    CS -->|SSE| C
  end
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Upload service | Presigned upload, dedupe by content hash, creates a `Document(status=pending)` |
| Ingestion workers | Parse → clean → chunk (~800 tokens, 100 overlap, heading-aware) → embed in batches → write |
| Vector and text index | ANN search filtered by `workspaceId` |
| Retriever | Hybrid search, then Reciprocal Rank Fusion, then optional cross-encoder rerank down to the top 6 |
| Chat service | Builds the conversation context, rewrites the query, assembles the prompt, streams the answer, saves the message with citations |

## 6. Query flow
<!-- archify:02-query-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/02-query-flow-dark.svg">
  <img src="../diagrams/svg/02-query-flow-light.svg" alt="Query flow: Question sent → Rewrite query → Hybrid retrieval → Merge + rerank → Generate answer → Stream + save">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  C->>Chat: POST /chats/:id/messages (SSE)
  Chat->>LLM: rewrite to standalone query (history-aware)
  Chat->>Embed: embed query
  par
    Chat->>Index: vector search top 20 (filter workspaceId)
  and
    Chat->>Index: keyword/BM25 top 20 (filter workspaceId)
  end
  Chat->>Chat: RRF merge → rerank → top 6
  Chat->>LLM: system rules + numbered chunks + question
  LLM-->>Chat: token stream
  Chat-->>C: SSE tokens, then citations
  Chat->>DB: save message + chunk ids
```

</details>
<!-- /archify:02-query-flow -->

## 7. Deep dives
**Chunking strategy**
- Fixed-size chunks are simple, but they split tables and sections. Heading-aware chunking keeps meaning together, which gives better recall.
- Each chunk stores `docId`, `page` and `headingPath`, so citations point to the exact source.

**Why hybrid retrieval**
- Vector search misses exact terms such as error codes, SKUs and names. BM25 misses paraphrases. Combining them with RRF is robust and needs no tuning.

**Grounding and hallucination control**
- The prompt tells the model to answer only from the numbered context, cite `[n]`, and otherwise say it doesn't know.
- After generation, citations that don't point to a provided chunk are dropped.

**Conversation memory**
- The last N turns go into the prompt verbatim. Older turns are compressed into a running summary.

## 8. Data model
- `workspaces {ownerId, members[]}`
- `documents {workspaceId, name, contentHash, status, pages}`
- `chunks {workspaceId, documentId, text, page, embedding[]}`
  - Vector index on `embedding` with `workspaceId` as a filter field.
- `chats`, `messages {role, content, citations[], tokensIn, tokensOut}`

## 9. Scaling
- **Index:** shard `chunks` by `workspaceId`, so queries hit one shard. Alternative: a dedicated vector DB (Pinecone, Qdrant) with a namespace per tenant.
- **Ingestion:** autoscale workers on queue depth. Batch embedding calls to stay under rate limits.
- **Chat:** stateless. SSE connections are long-lived, so scale on open connections, not CPU.
- **Caching:** cache query embeddings, and cache answers keyed by (workspace, normalized question, index version) for 1 hour.

## 10. Reliability
- Ingestion is idempotent: the job key is the content hash. A partial failure re-runs only the failed batches.
- Deleting a document is a soft delete followed by an async purge of its chunks. Queries filter out deleted docs immediately.
- If the LLM fails mid-stream, the client gets an `error` event and the partial message is saved with a `truncated` flag.

## 11. Security
- `workspaceId` filtering is enforced inside the retriever, never passed in from the client.
- Document text is untrusted and may contain prompt injection. The system prompt treats it as data, and the model has no tools that act.
- Encryption at rest, per-workspace RBAC and an audit log of queries.

## 12. Quality and observability
- An offline eval set of questions with expected sources. Retrieval hit-rate@6 and answer faithfulness are tracked on every change to chunking or prompts.
- Every answer logs the retrieved chunk ids, for debugging.

## 13. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Atlas Vector Search | Separate vector DB | One datastore and simpler ops at this scale. Move out if vectors exceed what the cluster handles |
| Rerank step | No rerank | +100–200 ms, but noticeably better precision |
| SSE | WebSocket | One-way streaming is enough, and SSE is simpler behind load balancers |

## Real-world use cases
- Company HR / policy assistant (leave policy, reimbursements)
- Product help center that answers from your docs with citations
- Students chatting with notes, textbooks and previous-year papers
- Sales teams querying proposals and case studies

## How to implement it for real
- Data: open-source documentation (e.g. React, Express or MongoDB docs; check each license) or your college notes
- MVP: workspaces, PDF/URL upload, streaming answers with [n] citations, "not found" behavior
- Show it off: a public demo over a popular library's docs, plus a small retrieval eval table
