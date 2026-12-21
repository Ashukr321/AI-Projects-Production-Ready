<p align="center"><img src="../assets/banners/22.svg" alt="22 · Collaborative AI Document Editor" width="100%"></p>

# 22 · Collaborative AI Document Editor — Senior System Design

> **Senior tier.** A shared document editor where many people edit the same doc in real time, and an **AI co-writer is another collaborator**. It can rewrite sections, insert content, answer comments and run "make the whole doc more formal" while humans keep typing. The hard part is **merging AI edits with human edits without conflicts or lost work**.

## 1. Context
- 2M documents edited per day, up to 50 simultaneous editors on popular docs.
- AI edits are slow (seconds) and large (whole sections). Humans keep typing while the AI is "thinking".
- Users must be able to see, accept, reject and undo AI suggestions.

## 2. Requirements and SLOs
**Functional:** real-time co-editing, presence (cursors), comments, version history, offline editing with sync, AI actions (rewrite selection, continue writing, summarize, apply a doc-wide change) as **suggestions** that can be accepted or rejected.

| SLO | Target |
|---|---|
| Local keystroke latency | Instant (optimistic, local-first) |
| Remote edit propagation | p95 ≤ 150 ms in the same region |
| Convergence | **All replicas converge to the same document.** Zero lost edits |
| Durability | An acknowledged edit is never lost |
| AI suggestion | Streams within 1.5 s, never blocks human typing |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Concurrent docs open | 300k, ~600k WebSocket connections |
| Ops/s | ~200k edit ops/s overall, bursty per doc |
| Storage | Op log + periodic snapshots. Compaction is essential |
| AI requests | ~1M/day. Streaming generation turned into CRDT ops |

## 4. Architecture
```mermaid
flowchart LR
  C1[Client A: local CRDT replica] <-->|WebSocket| CS[Collab Server<br/>doc room owner]
  C2[Client B] <-->|WebSocket| CS
  CS --> RT[Doc Router: docId → owning server<br/>consistent hashing]
  CS --> OL[(Op Log - append-only)]
  CS --> SN[(Snapshots - object storage)]
  CS <--> AIW[AI Collaborator Worker<br/>joins the room as a peer]
  AIW --> LLM[LLM Gateway - streaming]
  CS --> PS[(Presence - Redis, ephemeral)]
  CS -->|doc changed| K[(Event stream)] --> IDX[Search index, notifications, history]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| CRDT model (e.g. Yjs / Automerge) | Edits merge without central locking, which supports offline work. Trade-off: memory overhead and the need for compaction |
| Collab server | **One owner per doc** (routed by consistent hashing). Relays ops, persists to the op log before acknowledging, broadcasts |
| AI collaborator | Joins the doc as a **peer with its own CRDT client id**. Its edits are anchored to *relative positions* (CRDT item ids), not character offsets, so human typing during generation doesn't misplace them |
| Suggestion layer | AI output is written into a "suggestion" mark or branch. Accept = merge into the main content, reject = delete. Both are ordinary CRDT ops, so they sync and undo naturally |
| Snapshotting | Every N ops or minutes, snapshot the doc state and truncate the log. Clients load snapshot + tail |

## 6. Critical flow: AI rewrite while humans type
<!-- archify:22-ai-rewrite-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/22-ai-rewrite-flow-dark.svg">
  <img src="../diagrams/svg/22-ai-rewrite-flow-light.svg" alt="AI rewrite while humans type: Request rewrite → AI job → AI joins as peer → Generate → Suggestion ops → Suggestion shown → Accepted">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  UserA->>CollabSrv: "AI: rewrite paragraph 3 formally"
  CollabSrv->>AIWorker: job(docId, anchor = relative pos of ¶3 start/end)
  AIWorker->>CollabSrv: join as peer, load state
  AIWorker->>LLM: ¶3 text + instruction (stream)
  UserB->>CollabSrv: typing in ¶5 (concurrent)
  LLM-->>AIWorker: tokens
  AIWorker->>CollabSrv: insert suggestion ops anchored at ¶3 (batched every 100ms)
  CollabSrv-->>UserA: suggestion appears
  CollabSrv-->>UserB: suggestion appears, ¶5 edits intact
  UserA->>CollabSrv: accept → ops replace original ¶3
```

</details>
<!-- /archify:22-ai-rewrite-flow -->

## 7. Deep dives
1. **Why CRDTs instead of OT here.** Operational transformation (Google Docs' approach) needs a central server to transform every op, so offline work and a long-running AI peer are harder. With CRDTs, any peer, the AI included, can edit concurrently, and everything converges.
2. **Stale AI context.** The AI read ¶3 at time T, but a human edited ¶3 at T+2 s. Detection: compare ¶3's version vector at accept time. Resolution: mark the suggestion "outdated" and offer to regenerate. **Never silently overwrite human edits.**
3. **Doc-wide AI edits** ("make all headings sentence case"). Break the change into per-block suggestions, so they can be reviewed and partially accepted. Keep each block's LLM call small.
4. **Hot documents.** A doc with 50 editors plus AI on a single owner server: batch op broadcasts (16–50 ms), coalesce cursor updates, cap presence fan-out.
5. **Op log growth.** CRDT tombstones accumulate. Run periodic garbage collection when all clients have acknowledged past a point, and rebase snapshots.

## 8. Data and consistency
| Data | Store | Guarantee |
|---|---|---|
| Op log | Append-only (Postgres partitioned / FoundationDB / Kafka) | Durable before acknowledgement |
| Snapshots | Object storage | Rebuildable from the log |
| Presence | Redis with a TTL | Ephemeral, loss is acceptable |
| Doc metadata, permissions | Postgres | Strong |

## 9. Failure modes
| Failure | Mitigation |
|---|---|
| Collab server crash | Router reassigns the doc. Clients reconnect, send unacknowledged ops, and the server rebuilds from snapshot + log |
| Split brain (two owners) | Lease-based ownership with fencing tokens. Op log writes are rejected from a stale owner |
| AI worker dies mid-stream | Suggestion left partial and marked incomplete. The user retries, and the main content is untouched |
| Client offline for days | CRDT merges on reconnect. Huge divergence triggers a "review changes" UI |

## 10. Security
- Permissions are checked on WebSocket join and per op (viewers can't send ops).
- The AI acts with the **invoking user's** permissions and can only see docs that user can see.
- Prompt injection inside the doc is limited because the AI can only produce suggestions, which a human accepts.

## 11. Evolution path
- **v1:** a single-server Yjs room, AI rewrite as a simple replace with a lock on the paragraph.
- **v2:** AI as a CRDT peer with suggestions, op log + snapshots, doc routing.
- **v3:** offline-first, doc-wide AI edits, multi-region with doc home regions.

## 12. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| CRDT | OT | Offline support plus a long-running AI peer |
| AI as a peer with relative anchors | AI replaces text by offset | Offsets break under concurrent edits |
| Suggestions, not direct edits | AI writes directly | Trust, undo, review |

## Real-world use cases
- Notion or Google-Docs-style editors with AI writing
- Proposal and RFP writing for sales teams
- Legal drafting with clause suggestions
- Content and marketing teams co-writing articles

## How to implement it for real
- Stack: Yjs + y-websocket + a TipTap React editor, plus an AI worker joining as a Yjs peer
- MVP: real-time co-editing, AI rewrite as an accept/reject suggestion, version history
- Show it off: two people typing while the AI rewrites a paragraph, with no lost edits

## 13. Questions a senior interviewer will ask
- Explain how two concurrent inserts at the same position converge in your CRDT.
- How do you move a hot document to another server without dropping edits?
- How does undo work when AI and human ops are interleaved?
