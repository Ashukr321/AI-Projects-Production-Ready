<p align="center"><img src="../assets/banners/28.svg" alt="28 · Codebase Assistant" width="100%"></p>

# 28 · Code RAG — Codebase Q&A Assistant — Senior System Design

> **RAG pattern: Code RAG (structure-aware retrieval).** Code isn't prose. "Where do we validate JWTs and who calls it?" needs **symbol definitions, call graphs and cross-file references**, not similar-looking paragraphs. This system indexes repos with parsers, combining syntax trees, a symbol graph, embeddings and keyword search, and keeps the index fresh on every commit.

## 1. Context
- An engineering org with 2,000 repos (monorepo + microservices) and 80M lines of code, in TS, Go, Python and Java.
- Use cases: onboarding Q&A, "how does X work", impact analysis ("what breaks if I change this function?"), finding examples.
- Developers only trust answers that link to exact lines at the current commit.

## 2. Requirements and SLOs
**Functional:** ask about a repo or the whole org, get answers with file:line links at a specific commit, go to definition and references, impact analysis, and the same in IDE and Slack.

| SLO | Target |
|---|---|
| Index freshness | Default branch indexed ≤ 5 min after a push |
| Answer latency | p95 ≤ 8 s |
| Link accuracy | 100% of cited lines exist at the cited commit |
| Access control | Users only get answers from repos they can read |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Code | 80M LOC → ~10M symbol-level chunks |
| Churn | ~20k commits/day → **incremental indexing** (only changed files re-parsed and re-embedded) |
| Embedding cost | Full re-embed ~10M chunks is a one-off. Incremental is ~1% per day |
| Queries | 3k devs × 20/day = 60k/day |

## 4. Architecture
```mermaid
flowchart TB
  GH[Git host webhooks: push] --> IQ[(Index Queue)]
  IQ --> IW[Indexer: diff changed files]
  IW --> TS[Tree-sitter parse → symbols,<br/>imports, calls]
  TS --> SG[(Symbol Graph: def, ref, call,<br/>import edges @commit)]
  TS --> CH[Chunker: function/class-level<br/>+ docstrings + file summary]
  CH --> EMB[Code embeddings]
  EMB --> VI[(Vector index)]
  CH --> KW[(Trigram/keyword index - exact identifiers)]
  Q[Dev: IDE / web / Slack] --> API[Query API] --> PL[Retrieval planner]
  PL --> KW & VI & SG
  PL --> EXP[Context expander: follow defs/callers<br/>1–2 hops, token budget]
  EXP --> LLM[LLM answer with file:line cites]
  API --> ACL[(Repo permissions from git host)]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Parser-based chunking | Chunk by function or class (from the syntax tree), never fixed size. Chunk metadata: path, symbol name, signature, commit |
| Symbol graph | Definitions, references, calls and imports. Answers "who calls X" deterministically, and grounds the LLM's claims about relationships |
| Keyword/trigram index | Identifiers (`validateJwt`, `ERR_TOKEN_EXPIRED`) need exact matching, where embeddings are weak |
| Retrieval planner | Identifier in the question → keyword + graph first. Conceptual question ("how is auth done?") → vectors over file and module summaries first |
| Context expander | From the top hits, pull in definitions of called functions and types up to a token budget, so the LLM sees the needed context |
| Incremental indexer | Content-hash per file. Only changed files are re-parsed. Graph edges updated for affected symbols |

## 6. Deep dives
1. **Commit-consistent answers.** Every chunk and edge is tagged with the commit it came from. An answer is built from one consistent snapshot, and links pin the SHA, so line numbers don't drift.
2. **Monorepo scale.** Shard the index by repo or path. Precompute module summaries (LLM) so "big picture" questions retrieve summaries before code.
3. **Impact analysis.** A reverse call-graph traversal from the changed symbol, ranked by test coverage and service boundary. The LLM explains the result, the graph computes it.
4. **Secrets in code.** Scan for secrets before indexing, redact them, and never embed `.env` or key files.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Dynamic calls (reflection, DI) missing from the graph | Mark the graph as best-effort, fall back to text search, say so in the answer |
| Stale index after a force-push | Reindex on ref update, garbage-collect orphaned commits |
| Huge generated files | Skip lists (vendor, dist, lockfiles), size caps |

## 8. Evolution path
**v1:** single repo, AST chunking + embeddings → **v2:** symbol graph, keyword index, incremental indexing, ACLs → **v3:** org-wide, impact analysis, IDE plugin, PR-aware answers ("how does this PR change auth?").

## Real-world use cases
- Developer onboarding in large codebases
- Impact analysis before refactors
- Internal developer portals and Slack bots
- Open-source maintainers answering "how does X work"

## How to implement it for real
- Data: index a popular open-source repo (e.g. Express or a mid-size React project) plus your own repos
- MVP: tree-sitter chunking, symbol graph, keyword + vector retrieval, answers with file:line@sha links
- Show it off: a "who calls X" answer that's correct, and incremental re-indexing after a push

## 9. Questions a senior interviewer will ask
- Why does fixed-size chunking fail for code, and what do you do instead?
- How do you keep 2,000 repos indexed within 5 minutes of a push, cheaply?
- How does the system answer "what breaks if I rename this function?"
