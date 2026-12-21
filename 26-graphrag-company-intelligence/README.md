<p align="center"><img src="../assets/banners/26.svg" alt="26 · Company &amp; Market Intelligence" width="100%"></p>

# 26 · GraphRAG — Company & Market Intelligence — Senior System Design

> **RAG pattern: GraphRAG (knowledge graph + vectors).** Vector search finds *similar text*. It fails on questions about **relationships across many documents**: "Which of our suppliers share board members with competitors?" or "What are the main themes across 10k news articles about EV batteries?" GraphRAG extracts entities and relationships into a graph, builds community summaries, and answers from both the graph and the text.

## 1. Context
- An analyst team tracking 20k companies across news, filings, earnings calls and internal CRM notes.
- Two question types:
  - **Local:** about specific entities ("Tell me about X's partnerships").
  - **Global:** across the whole corpus ("What are the emerging risks in this sector?").

## 2. Requirements and SLOs
**Functional:** entity and relationship extraction, an entity-resolution UI, graph exploration, local and global Q&A with citations, change alerts ("new relationship detected").

| SLO | Target |
|---|---|
| Entity resolution precision | ≥ 95% (merging two different "Apple Inc" entities poisons the graph) |
| Ingestion freshness | New article in the graph within 30 min |
| Local answer latency | p95 ≤ 5 s. Global answers ≤ 30 s, served from precomputed summaries |
| Indexing cost | Tracked per document. Extraction is the cost driver |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Docs | 50k new/day, 20M total |
| Extraction | ~1 LLM call per chunk → ~400k calls/day. **Use the cheapest model that passes extraction evals** |
| Graph | ~30M entities, ~200M relationships |
| Community summaries | Hierarchical (Leiden clustering), recomputed incrementally for changed communities only |

## 4. Architecture
```mermaid
flowchart TB
  SRC[News, filings, transcripts, CRM] --> ING[Ingest + chunk]
  ING --> EXT[LLM Extractor: entities, relations,<br/>claims - JSON schema]
  EXT --> ER[Entity Resolution: blocking + embeddings<br/>+ rules + human review queue]
  ER --> G[(Graph DB: Neo4j / Neptune)]
  ING --> VI[(Vector index: chunks)]
  G --> CD[Community Detection - Leiden]
  CD --> CS[Community Summarizer - LLM]
  CS --> SI[(Summary index)]
  Q[Question] --> QR[Query Router: local vs global]
  QR -->|local| LR[Entity link → graph neighborhood<br/>+ related chunks]
  QR -->|global| GR[Map over community summaries<br/>→ reduce]
  LR & GR --> LLM[Answer LLM + citations]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Extractor | Schema-constrained (`Company`, `Person`, `Product`, `INVESTS_IN`, `SUPPLIES`...). Each edge records its **source chunk** for provenance |
| Entity resolution | The hardest part. Blocking by name and country, embedding similarity, rules (ticker or registration ID match), and a human queue for ambiguous merges. Merges are reversible |
| Community summaries | Pre-written descriptions of each cluster at several levels. Make global questions answerable without reading 20M docs per query |
| Query router | Classifies the question. Local questions get a graph traversal (1–2 hops) plus vector chunks. Global questions map-reduce over summaries |
| Incremental updates | New docs touch some entities, so only the affected communities are re-summarized. A full rebuild runs weekly |

## 6. Deep dives
1. **Why not vectors only?** "Suppliers that share board members with competitors" is a graph join. Embeddings can't express multi-hop structure.
2. **Entity-resolution errors spread.** One bad merge links unrelated facts. Every merge has a confidence and provenance, can be split, and is audited by sampling.
3. **Cost.** Graph construction is expensive (an LLM call per chunk). Use a small model, batching, skipping boilerplate, and a cache for repeated syndicated articles (deduplicated by near-duplicate hashing).
4. **Temporal edges.** Relationships have `validFrom/validTo` ("X was CEO until 2025"), so questions can be answered as of a date.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Extraction hallucinates relations | Require the evidence span, and a verifier pass for high-impact edge types |
| Graph and vector index out of sync | One change log feeds both. Consistency checker job |
| Hub entities ("Government", "Google") blow up traversals | Cap degree in traversals, rank neighbors by edge weight and recency |

## 8. Evolution path
**v1:** vector RAG + simple entity tags → **v2:** graph with extraction + resolution, local queries → **v3:** communities, global queries, temporal edges, alerts.

## Real-world use cases
- VC and PE deal sourcing and research
- Supply-chain risk monitoring
- KYC/AML link analysis (shared directors, addresses)
- Competitive intelligence for strategy teams

## How to implement it for real
- Data: the GDELT news dataset (free), Wikidata for entities, SEC EDGAR filings
- MVP: LLM entity/relation extraction → Neo4j → local graph Q&A with sources
- Show it off: a question vector RAG gets wrong but GraphRAG answers correctly (multi-hop)

## 9. Questions a senior interviewer will ask
- When does GraphRAG beat vector RAG, and when is it not worth the cost?
- How do you do entity resolution at 30M entities?
- How do you keep community summaries fresh without rebuilding everything?
