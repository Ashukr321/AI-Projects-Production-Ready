<p align="center"><img src="../assets/banners/09.svg" alt="09 · Semantic Search &amp; Recommendations" width="100%"></p>

# 09 · AI Semantic Search & Recommendations (E-commerce) — System Design

## 1. Problem
An online store wants search that understands intent ("comfy shoes for standing all day under 3k") and personalized recommendations ("similar items", "you may also like", homepage feed), instead of keyword matching and "bestsellers".

## 2. Requirements
**Functional**
- Natural-language search with extracted filters (price, size, color, category).
- Similar-item, frequently-bought-together and personalized homepage recommendations.
- Results update as users browse within the same session.

**Non-functional**
- Search in under 200 ms (p95). Recommendations in under 100 ms.
- A catalog of 2M SKUs. Product updates are searchable within 5 minutes.
- Measurable lift through A/B testing: click-through rate, conversion, revenue per session.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Catalog | 2M products × 1024-dim vector | ~8 GB of vectors: **fits in memory per replica** |
| Search QPS | 5M searches/day | **~60 avg, ~600 peak** |
| Rec requests | 30M page views/day | **~350 avg, ~3.5k peak** |
| Events | 300M/day (views, clicks, carts) | **~3.5k events/s** into the stream |

**Takeaway:** an LLM on the request path at 600 QPS is too slow and too expensive. **LLMs work offline** (enriching products) and only optionally online for query parsing, with caching.

## 4. High-level architecture
```mermaid
flowchart TB
  subgraph Offline / Near-line
    CAT[(Catalog DB)] -->|change stream| ENR[Enrichment Workers<br/>LLM: attributes, tags, clean titles]
    ENR --> EMB[Embedding Workers]
    EMB --> VI[(Vector Index - ANN)]
    ENR --> KI[(Keyword Index - BM25)]
    EV[(Event Stream)] --> FS[Feature Builder] --> FST[(Feature Store: user + item features)]
    EV --> CF[Batch jobs: co-purchase, item2item] --> FST
  end
  subgraph Online
    C[Client] --> API[Search/Rec API]
    API --> QU[Query Understanding<br/>cache → small LLM → filters + rewrite]
    API --> RET[Candidate Retrieval<br/>vector + keyword + CF]
    RET --> VI & KI & FST
    API --> RK[Ranker<br/>features → score, business rules]
    RK --> FST
    C -->|events| EV
  end
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Enrichment (offline LLM) | Pulls structured attributes from messy product titles and descriptions ("material: leather, occasion: formal"), writes synonyms and a clean summary for embedding |
| Query understanding | Turns "red dress under 2k for wedding" into `{category: dress, color: red, priceMax: 2000, occasion: wedding}` plus a semantic query. Cached aggressively because popular queries repeat |
| Candidate retrieval | Merges about 500 candidates from vector search, BM25 and collaborative filtering (item-to-item, co-purchase) |
| Ranker | A learning-to-rank model (start with a weighted formula) over features: similarity, popularity, price fit, user affinity, stock, margin |
| Business rules | Hide out-of-stock items, boost promotions, diversify (max N per brand) |
| Event pipeline | Click and cart events update session features in real time and train the ranker in batch |

## 6. Search flow
<!-- archify:09-search-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/09-search-flow-dark.svg">
  <img src="../diagrams/svg/09-search-flow-light.svg" alt="Search flow: Search query → Parsed query cached? → Retrieve → Rank → Results">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  User->>API: q="comfy shoes standing all day under 3k"
  API->>Cache: parsed query?
  alt miss
    API->>LLM: extract filters + rewrite (small model)
    API->>Cache: store (TTL 1 day)
  end
  par
    API->>VectorIdx: ANN(query emb) with filters
  and
    API->>KeywordIdx: BM25 with filters
  end
  API->>Ranker: candidates + user features
  Ranker-->>API: top 48
  API-->>User: results (+ log impression)
```

</details>
<!-- /archify:09-search-flow -->

## 7. Deep dives
- **Cold start:** new products have no clicks but get enriched embeddings immediately, so they can still be found. New users get popular-in-segment items until there is session data.
- **Two-stage retrieve-then-rank** keeps latency low: cheap retrieval over 2M items, then an expensive ranker over 500.
- **Evaluation:** offline NDCG@10 on logged clicks, then an online A/B test through a feature-flag service, with guardrail metrics.

## 8. Data model
- `products {sku, title, attrs{}, enrichedAttrs{}, embedding, stock, price}`
- `events {userId|sessionId, type, sku, ts}` in the stream, landing in a warehouse
- Feature store: `user:{id} → {topCategories, priceBand, recentSkus}` and `item:{sku} → {ctr7d, popularity}`

## 9. Scaling and reliability
- Index replicas sit behind a load balancer. Rebuild in the background and switch an alias, with no downtime.
- If query understanding (the LLM) times out after 150 ms, fall back to the raw query plus keyword search.
- If the recommendation service fails, show precomputed popular lists from the CDN.

## 10. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| LLM offline for enrichment | LLM per request | Latency and cost at 600 QPS |
| Hybrid retrieval | Vector-only | Exact SKU, brand and model-number matches matter in e-commerce |
| Formula ranker first | Machine-learning ranker on day 1 | Ship first, collect data, then train |

## Real-world use cases
- E-commerce search ("shoes for standing all day under 3k")
- Food delivery menu search and dish recommendations
- Real-estate and job listings search
- Content platforms: similar articles or videos

## How to implement it for real
- Data: public e-commerce product datasets (Kaggle has Flipkart and Amazon product subsets)
- MVP: LLM product enrichment offline, hybrid search with filters, similar-items rail, click logging
- Show it off: a side-by-side comparison of keyword search vs your search on 20 natural-language queries
