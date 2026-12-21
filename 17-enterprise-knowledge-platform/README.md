<p align="center"><img src="../assets/banners/17.svg" alt="17 · Enterprise Knowledge Platform" width="100%"></p>

# 17 · Enterprise Knowledge Platform (Permission-Aware RAG) — Senior System Design

> **Senior tier.** Project 02 was "chat with my uploaded PDFs". This one is "chat with *everything* the company knows: Google Drive, Confluence, Slack, Jira, GitHub, Salesforce". Every answer must respect who can see what, in real time, across 10k employees and multiple data-residency regions.

## 1. Context
- An enterprise of 10k–100k employees with knowledge spread across 10+ SaaS tools.
- Permissions are complex and change constantly (shared drives, private channels, groups inside groups).
- **The worst failure is a permission leak**, such as an intern's answer quoting the CEO's private M&A doc. That is worse than any downtime.

## 2. Requirements and SLOs
**Functional:** connectors for 10+ sources, unified search and chat with citations, answers limited to what the asking user can access, admin controls (exclude sources, retention), analytics on knowledge gaps.

| SLO | Target |
|---|---|
| Permission correctness | **0 known leaks.** A revoked permission takes effect in ≤ 5 min |
| Content freshness | p95 ≤ 10 min from source edit to searchable |
| Chat latency | First token p95 ≤ 2 s |
| Search availability | 99.95% |
| Data residency | EU tenant data never leaves the EU region |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Documents | 50 tenants × 20M docs = **1B docs**, ~5B chunks |
| Vectors | 5B × 1024 dims × 1 byte (int8 quantized) ≈ **5 TB** + HNSW graph overhead |
| Change events | ~2k/s across connectors (edits, permission changes) |
| Queries | 500k users × 15/day ≈ **90 QPS avg, 900 peak** |
| LLM cost | ~$0.01/answer → ~$75k/month. Main levers: caching and model routing |
| Embedding re-index | A model upgrade means re-embedding 5B chunks. **Plan it as a migration project** (dual-index, backfill, cutover) |

## 4. Architecture: control plane vs data plane
```mermaid
flowchart TB
  subgraph Control Plane - global
    ADM[Admin Console] --> TEN[(Tenant config, connector creds,<br/>region assignment)]
    SCH[Connector Scheduler]
  end
  subgraph Data Plane - per region EU / US
    SRC[SaaS sources] -->|webhooks + incremental crawl| CON[Connector Workers]
    SCH --> CON
    CON --> CQ[(Change Log - Kafka)]
    CQ --> CP[Content Pipeline: parse → chunk → embed]
    CQ --> AP[ACL Pipeline: resolve principals,<br/>expand groups]
    CP --> IDX[(Search Index: vectors + BM25<br/>chunk.acl = allowed principal ids)]
    AP --> IDX
    AP --> PG[(Identity Graph: user → groups)]
    U[User] --> GW[Query Gateway] --> QS[Query Service]
    QS --> PG
    QS -->|filter: acl ∩ user principals| IDX
    QS --> PC[Post-retrieval permission check<br/>live call for sensitive sources]
    QS --> LLM[LLM Gateway]
  end
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Connector framework | One interface: `listChanges(cursor)`, `fetch(id)`, `getAcl(id)`. Handles each source's rate limits, pagination cursors, webhook gaps and token refresh. **Connectors are 50% of the engineering effort** |
| ACL pipeline | Normalizes each source's permission model into `principalIds[]` (users, groups, "anyone in domain"). Expands nested groups through the identity graph |
| Identity graph | Users and groups synced from the identity provider (Okta, Azure AD) and the sources. Query time: `user → all principal ids` (cached, ≤ 5 min stale) |
| Search index | A vector + keyword index with **pre-filtering** on `acl`. Sharded by tenant, int8 quantization |
| Query service | Query rewrite, hybrid retrieval with ACL filter, rerank, **a second live permission check** on the top-k for high-sensitivity sources, then generation |

## 6. Critical flow: a permission revoked
<!-- archify:17-revocation-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/17-revocation-flow-dark.svg">
  <img src="../diagrams/svg/17-revocation-flow-light.svg" alt="A permission revoked: Doc unshared → ACL changed → Fetch ACL → Update chunks → Alice asks → X excluded">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Drive->>Connector: webhook: doc X unshared from Alice
  Connector->>ChangeLog: acl_changed(X)
  ACLPipeline->>Drive: getAcl(X)
  ACLPipeline->>Index: update chunks of X: acl = [...] (without Alice)
  Note over ACLPipeline,Index: target ≤ 5 min
  Alice->>Query: question
  Query->>Index: filter acl ∩ Alice principals → X excluded
  Query->>Drive: (sensitive source) live check on top-k as a backstop
```

</details>
<!-- /archify:17-revocation-flow -->

## 7. Deep dives
1. **Pre-filtering vs post-filtering.** Post-filtering (retrieve top 50, then drop forbidden) returns empty results for users with narrow access and leaks through timing. Pre-filtering inside ANN search is correct but can hurt the HNSW graph walk. Solution: filtered HNSW, plus a per-tenant partition, plus overfetching when the filter is selective.
2. **Group explosion.** "All employees" contains 100k users. Store group principal ids on the chunk, not expanded users, and expand the *user's* groups at query time (small set).
3. **Freshness vs cost.** Webhooks where the source supports them, an incremental crawl with cursors otherwise, and a full nightly reconcile to catch missed events. Permission changes get priority over content changes in the queue.
4. **Model or index migration.** Dual-write to the new index, backfill by tenant, shadow-read and compare recall, cut over per tenant, keep the old index for rollback.

## 8. Data and consistency
| Data | Store | Consistency |
|---|---|---|
| Chunks, vectors, ACL | Search index (Vespa / OpenSearch / Atlas Vector) | Eventually consistent ≤ 5 min. Backstopped by a live check |
| Identity graph | Postgres or a graph table plus a Redis cache | Read-your-writes not required |
| Connector cursors | Postgres, transactionally updated with the change-log offset | Exactly-once ingestion per cursor |
| Tenant config, credentials | Control-plane DB + KMS | Strong |

## 9. Multi-region and tenancy
- Each tenant is pinned to one region. The data plane is fully regional, and only control-plane metadata (with no content) is global.
- Noisy neighbors: per-tenant queues and quotas. Large tenants get dedicated index shards.

## 10. Failure modes
| Failure | Detection | Impact | Mitigation |
|---|---|---|---|
| Missed revocation webhook | Nightly reconcile diff | Stale access | Live check for sensitive sources, reconcile, revocation priority |
| Identity provider sync lag | Sync age metric | User sees too little or too much | Fail closed: if the user's groups are older than X, use only direct-user ACLs |
| Connector token revoked | 401 rate | Stale data | Pause the source, alert the admin, show a "source stale" banner |
| Index shard down | Health checks | Partial results | Replicas. The answer says "some sources unavailable" |
| Prompt injection in a document | Eval suite, output scanning | Data exfiltration through answers | Content treated as data, no tools in answer generation, link sanitization |

## 11. Security and threat model
- Threats: cross-tenant leak, cross-user leak, a malicious document injecting instructions, a compromised connector credential.
- Controls: tenant id in every index query (enforced in the repository layer), per-tenant encryption keys, short-lived source tokens, audit log of every answer with its chunk ids (needed for legal holds).

## 12. Evolution path
- **v1:** 3 connectors (Drive, Confluence, Slack), a single region, pre-filter ACL, nightly reconcile.
- **v2:** webhooks, identity-provider group sync, live permission check, eval harness.
- **v3:** multi-region residency, an agent that can act (create a Jira ticket), personalized ranking.

## 13. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| ACL on chunk + query-time group expansion | Per-user indexes | Storage blow-up and impossible updates |
| Fail closed on stale identity | Fail open | A leak costs more than a missing answer |
| Regional data planes | One global cluster | Residency law (GDPR) and smaller blast radius |

## Real-world use cases
- Enterprise search across Drive, Confluence, Slack and Jira
- IT and HR helpdesk over internal knowledge
- Consulting firms reusing past proposals and deliverables
- Onboarding assistant for new employees

## How to implement it for real
- Data: a free Google Workspace or Google Drive test account and a free Slack workspace, with docs shared to some users and not others
- MVP: 2 connectors, ACL-filtered retrieval, a revocation test (unshare → no longer answered)
- Show it off: an automated test proving user A never gets user B's private doc

## 14. Questions a senior interviewer will ask
- How do you prove there are no permission leaks? (Property-based tests on random ACLs, a canary "honeypot" doc per tenant, audit sampling.)
- How long does it take to re-embed 5B chunks, and what does it cost?
- A user is removed from a group in Okta. Walk through the exact timeline until they lose access.
