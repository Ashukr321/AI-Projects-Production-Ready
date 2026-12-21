<p align="center"><img src="../assets/banners/34.svg" alt="34 · RAGOps Platform" width="100%"></p>

# 34 · RAGOps — RAG Evaluation & Optimization Platform — Senior System Design

> **RAG pattern: RAG about RAG.** Every team building RAG asks the same questions: "Is my chunking good? Did the new embedding model help? Why did this answer hallucinate?" This platform takes a team's RAG pipeline config and test questions, runs **experiments** (chunk size × embedding model × retriever × reranker × prompt), scores retrieval and answers, and recommends the best configuration, then monitors it in production.

## 1. Context
- Internal platform team supporting 30 product teams that each run RAG (projects 02, 17, 25–33 are its "customers").
- Changes today are made by gut feel. Regressions ship silently.

## 2. Requirements and SLOs
**Functional:** dataset management (questions, gold passages, gold answers), synthetic test generation, experiment grid runs, metrics (retrieval + generation), comparison UI, CI gate, production monitoring with sampled online scoring.

| SLO | Target |
|---|---|
| Experiment turnaround | 500 questions × 12 configs ≤ 30 min |
| Metric stability | Re-running the same config gives scores within ±2% |
| CI gate | PR pipeline result in ≤ 10 min (smaller smoke set) |
| Judge agreement | LLM-judge vs human labels ≥ 80% agreement, re-checked monthly |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Grid run | 500 q × 12 configs = 6k pipeline runs + 6k judge calls |
| Index builds | Each chunking/embedding combination needs its own index. **Cache indexes by (corpus hash, chunker, embedder)** |
| Cost per experiment | Dominated by embedding the corpus per new combination and by judge tokens |

## 4. Architecture
```mermaid
flowchart TB
  UI[Experiment UI / CLI / CI] --> API[Experiment API]
  API --> DSET[(Datasets: questions, gold refs, versions)]
  API --> SYN[Synthetic QA generator - LLM<br/>from corpus, human-reviewed]
  API --> ORCH[Experiment Orchestrator: grid → jobs]
  ORCH --> IB[Index Builder - cached by config hash]
  IB --> IDXS[(Experiment indexes)]
  ORCH --> RUN[Pipeline Runner: retrieve → rerank → generate]
  RUN --> IDXS
  RUN --> SC[Scorers]
  SC --> RM[Retrieval: recall@k, MRR, nDCG vs gold]
  SC --> GM[Generation: faithfulness, answer relevance,<br/>correctness - LLM judge + rules]
  SC --> RES[(Results store: ClickHouse)]
  RES --> CMP[Compare + significance tests]
  PROD[Production RAG traffic sample] --> MON[Online scorer: faithfulness,<br/>retrieval confidence drift] --> RES
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Dataset versioning | Questions and gold refs are versioned with the corpus version. A score only means something against a pinned dataset |
| Synthetic generation | The LLM generates Q&A from chunks (including hard multi-hop and unanswerable ones). Humans review a sample to avoid testing on the model's own phrasing |
| Index cache | Content-addressed (corpus hash + chunker params + embedder). Shared between experiments, which is the biggest cost saver |
| Scorers | Retrieval metrics are deterministic against gold passages. Generation metrics use an LLM judge with a rubric and few-shot examples, calibrated against human labels |
| Significance | Paired bootstrap across questions. "+1.5% recall" isn't reported as a win unless it is statistically significant |
| Online monitoring | Sample 1% of production traffic, score faithfulness, alert on drift (e.g. a corpus update broke retrieval) |

## 6. Deep dives
1. **Judge reliability.** Use a different model family for judging than for generating (to reduce self-preference), score with a fixed rubric at temperature 0, and recalibrate against human labels monthly.
2. **Combinatorial explosion.** Don't run a full grid. Tune retrieval first (cheap, deterministic), then generation on the top 3 retrieval configs. Successive halving drops losers early.
3. **CI gate design.** A 50-question smoke set on every PR, the full suite nightly. The gate fails if faithfulness or recall drops beyond a tolerance vs main.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Overfitting configs to the test set | Hidden holdout set, periodic refresh with real production questions |
| Judge drift after a provider model update | Pin judge versions. A calibration check runs before trusting new scores |
| Expensive runaway grids | Budget per experiment, cost estimate shown before launch |

## 8. Real-world use cases
- **Any company with RAG in production:** platform or ML-infra teams need this before they can scale RAG safely.
- **AI consultancies:** prove to clients that config B beats config A with numbers.
- **LLM observability vendors** (combine with project 15) offer exactly this as a product.
- **Your own portfolio:** run it on your projects 02 / 25–33 and publish the results. A strong interview story.

## 9. How to implement it for real
- **MVP:** Node/Express orchestrator + BullMQ jobs, MongoDB for datasets and results (ClickHouse later), React comparison table with charts.
- **Data:** public QA benchmarks with gold passages (e.g. SQuAD- or Natural Questions-style datasets), or your own project 02 corpus plus 100 hand-written questions.
- **Experiments:** chunk size {300, 800, 1500} × {vector, hybrid} × {no rerank, rerank}. Report recall@5, faithfulness, cost and latency per config.
- **Show it off:** a GitHub Action that comments eval deltas on PRs to your RAG repo.

## 10. Questions a senior interviewer will ask
- How do you know your LLM judge is right?
- How do you avoid overfitting your RAG config to the eval set?
- What would you put in a CI gate for a RAG system?
