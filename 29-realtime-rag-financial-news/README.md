<p align="center"><img src="../assets/banners/29.svg" alt="29 · Financial News Copilot" width="100%"></p>

# 29 · Real-time RAG — Financial News & Markets Copilot — Senior System Design

> **RAG pattern: Streaming / time-aware RAG.** In markets, a 10-minute-old answer is wrong. Documents (news, filings, earnings transcripts, price data) arrive constantly, and **relevance decays with time**. "Why is the stock down today?" must use the last hour's news, not last year's. The index is a stream, and recency is part of retrieval.

## 1. Context
- A brokerage app with 2M users. Content: news wires, exchange filings, earnings call transcripts, social sentiment, tick data.
- Volume spikes at market open and on earnings days.
- Regulatory: no personalized investment advice. Answers must be factual and sourced, with disclaimers.

## 2. Requirements and SLOs
**Functional:** ask about a stock, sector or event. Answers cite timestamped sources. Combine news (text) with price moves (structured). Watchlist briefings, alerts.

| SLO | Target |
|---|---|
| Ingest-to-searchable | **p95 ≤ 30 s** for news wires |
| Answer latency | p95 ≤ 4 s |
| Temporal correctness | Answers say "as of HH:MM" and never present old news as current |
| Compliance | 100% of answers pass the advice/guarantee filter |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Docs | 200k news items/day. Spikes of 500/min at market open |
| Queries | 2M users × 2/day = 4M/day. **Peak ~1k QPS at open** |
| Cache | Many users ask about the same 50 hot tickers, so per-ticker answer caching with ~60 s TTL takes ~70% of load |
| Index | Hot tier (last 7 days, in memory) + warm tier (history) |

## 4. Architecture
```mermaid
flowchart LR
  WIRES[News wires, filings, transcripts] --> K[(Kafka)]
  K --> NP[Stream processor: dedupe near-duplicates,<br/>ticker tagging, entity linking]
  NP --> EMB[Embed - batch every 1s]
  EMB --> HOT[(Hot index: last 7 days<br/>in-memory, time-partitioned)]
  NP --> WARM[(Warm index: history)]
  MKT[Market data feed] --> TSDB[(Time-series DB: prices)]
  U[User] --> API[Query API] --> AC[(Answer cache per ticker+intent, TTL 60s)]
  API --> QP[Query parser: tickers, time window, intent]
  QP --> RET[Retriever: filter ticker+time,<br/>score = relevance × recency decay]
  RET --> HOT & WARM
  QP --> TSDB
  RET --> LLM[LLM: answer with timestamps]
  LLM --> CF[Compliance filter] --> U
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Stream ingestion | Near-duplicate detection (the same wire story syndicated 50 times), ticker extraction, micro-batched embedding (latency vs throughput) |
| Time-partitioned index | Hourly partitions in the hot tier, so time-range filters skip whole partitions and old partitions roll to warm storage |
| Recency-aware scoring | `score = similarity × e^(−λ·age)`, where λ depends on intent ("why down today" uses a steep decay, "company history" a flat one) |
| Structured + unstructured fusion | Price move from the time-series DB ("−6.2% since open") + news explaining it. The LLM links them and marks correlation, not causation |
| Compliance filter | Blocks buy/sell recommendations and price predictions. Adds disclaimers. Logs for audit |

## 6. Deep dives
1. **Freshness vs cost at open.** The answer cache key is (ticker, intent, minute bucket), and a new high-impact story for that ticker invalidates it. This collapses thousands of identical "why is X down" queries into one LLM call.
2. **Temporal grounding.** Each chunk carries `publishedAt`. The prompt includes the current time, and answers must cite times. A validator rejects answers that cite sources outside the requested window.
3. **Event bursts.** On an earnings release, autoscale embedding workers on Kafka lag, and prioritize wire news over social posts.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Ingestion lag during a spike | Lag SLO alarm. Answers show "latest source: HH:MM" so users see staleness |
| Fake or unverified news | Source trust tiers. Social content labeled unverified, never the only source |
| Model states a cause confidently | Prompt + validator require hedged language for causal claims |

## 8. Evolution path
**v1:** batch-indexed news RAG (hourly) → **v2:** Kafka streaming index, recency scoring, price fusion → **v3:** per-ticker cache, alerts, earnings-call deep dives, multi-language markets.

## Real-world use cases
- Brokerage apps: "why is this stock moving?"
- Fintech newsletters and market summaries
- Corporate treasury and risk monitoring
- Investor relations teams tracking peer news

## How to implement it for real
- Data: GDELT news (free), SEC EDGAR filings, a free-tier market data API
- MVP: Redpanda stream → embed → time-partitioned index → recency-weighted answers with timestamps and a compliance filter
- Show it off: ingest-to-answer latency under 30 s, and the per-ticker cache hit rate

## 9. Questions a senior interviewer will ask
- How do you make a vector index handle 500 inserts/min and time-range queries efficiently?
- How do you serve 1k QPS at market open without 1k LLM calls per second?
- How do you avoid answering "why is it down" with last month's news?
