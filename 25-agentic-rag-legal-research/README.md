<p align="center"><img src="../assets/banners/25.svg" alt="25 · Legal Research Assistant" width="100%"></p>

# 25 · Agentic RAG — Legal Research Assistant — Senior System Design

> **RAG pattern: Agentic / multi-hop RAG.** Basic RAG does one retrieval and then answers. Legal questions need **several dependent lookups**: find the statute, then the cases interpreting it, then check whether those cases were overruled, then compare jurisdictions. Here an agent plans the retrievals, runs them iteratively with tools, and stops when the evidence is sufficient.

## 1. Context
- Law firms with 5M+ documents: statutes, case law, the firm's own briefs and contracts.
- Questions such as "Can an employer in Maharashtra enforce a 2-year non-compete? Cite the controlling cases."
- **Citing an overruled case is malpractice.** Correctness and traceability beat speed.

## 2. Requirements and SLOs
**Functional:** multi-hop research, citation graph checks (overruled / distinguished / followed), jurisdiction filters, a research memo with pinpoint citations, a visible reasoning trace (which searches, which documents).

| SLO | Target |
|---|---|
| Citation validity | **100% of cited cases exist and are not overruled** (checked in code) |
| Answer time | p95 ≤ 90 s (users accept a wait for depth). Progress is streamed |
| Recall on benchmark questions | ≥ 90% of the expert-identified key authorities found |
| Cost | ≤ $1 per research question |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Corpus | 5M docs → ~150M chunks. Citation graph ~50M edges |
| Queries | 20k research questions/day ≈ 0.25 QPS, but **8–15 retrievals + 5–10 LLM calls each** |
| Token cost | ~150k tokens/question → model tiering (fast model for query planning and filtering, strong model for the memo) |

## 4. Architecture
```mermaid
flowchart LR
  U[Lawyer] --> API[Research API] --> AG[Research Agent<br/>plan → retrieve → read → reflect]
  AG --> T1[tool: search_statutes]
  AG --> T2[tool: search_cases - hybrid + jurisdiction filter]
  AG --> T3[tool: get_citing_cases - citation graph]
  AG --> T4[tool: check_treatment - overruled?]
  AG --> T5[tool: search_firm_docs - ACL filtered]
  T1 & T2 & T5 --> IDX[(Hybrid Index: BM25 + vectors)]
  T3 & T4 --> CG[(Citation Graph DB)]
  AG --> SCR[Scratchpad: evidence + open questions]
  AG --> VER[Citation Validator - code]
  VER --> MEMO[Memo Writer - strong LLM]
  AG -->|trace events| U
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Research agent | A ReAct-style loop with an explicit **plan** (sub-questions) and a **scratchpad** (evidence found, gaps). Stops on sufficiency or budget |
| Legal-aware chunking | Split by section, sub-section and paragraph number, so citations can point to an exact paragraph ("¶ 14") |
| Citation graph | Case → cites → case, with treatment labels. Answers "is this still good law?" with a deterministic graph query, not the LLM |
| Hybrid retrieval | Legal text is full of exact terms ("Section 27", "restraint of trade"), so BM25 weighting is high. Vectors handle paraphrased fact patterns |
| Citation validator | Every citation in the memo must exist in the scratchpad evidence, be valid law, and match the quoted text |

## 6. Flow
<!-- archify:25-research-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/25-research-flow-dark.svg">
  <img src="../diagrams/svg/25-research-flow-light.svg" alt="Research flow: Question → Plan → Search → Check treatment → Sufficient? → Validate citations → Memo">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Lawyer->>Agent: question + jurisdiction
  Agent->>Agent: plan 4 sub-questions
  loop until sufficient or budget
    Agent->>Tools: search (statute / cases / firm docs)
    Tools-->>Agent: top-k passages
    Agent->>Tools: get_citing_cases / check_treatment
    Agent->>Scratchpad: add evidence, update gaps
  end
  Agent->>Validator: candidate citations
  Validator-->>Agent: drop overruled/missing
  Agent->>MemoWriter: evidence → memo with pinpoint cites
```

</details>
<!-- /archify:25-research-flow -->

## 7. Deep dives
1. **When to stop.** A sufficiency check after each hop ("are all sub-questions answered with ≥ 2 authorities?"), plus a hard step and token budget. Infinite searching is the default failure of agentic RAG.
2. **Deterministic facts outside the LLM.** Whether a case was overruled and what its citation format is come from the graph and the database, never from model memory.
3. **Evaluation.** A gold set of attorney-written questions with key authorities. Metrics: authority recall, citation precision, memo faithfulness. Run on every prompt or model change.
4. **Agentic vs single-shot cost.** Route simple questions (definitions, one statute) to single-shot RAG with a classifier, and use the agent only for complex ones.

## 8. Failure modes
| Failure | Mitigation |
|---|---|
| Agent loops on the same search | Deduplicate queries, cap steps, force a reflection step |
| A hallucinated case name | The validator rejects any citation not present in retrieved evidence |
| Stale treatment data | Daily citation-graph ingestion. Memo shows a "treatment as of" date |
| Firm document leak across clients (ethical walls) | ACL filter per matter in the retriever, audit log |

## 9. Evolution path
**v1:** single-shot hybrid RAG with citations → **v2:** agent with tools and a citation graph → **v3:** cross-jurisdiction comparison, firm-precedent learning, a brief drafting mode.

## Real-world use cases
- Law firms and legal-tech startups
- In-house legal and compliance teams
- Tax and regulatory advisory
- Law students preparing case briefs

## How to implement it for real
- Data: public Indian legal sources such as India Code (statutes) and published court judgments (e.g. via Indian Kanoon, respecting its API terms)
- MVP: agent with search + citation-graph tools, scratchpad, citation validator, memo output
- Show it off: a benchmark of 20 legal questions with authority recall, and zero fabricated citations

## 10. Questions a senior interviewer will ask
- How do you stop an agent from over-searching while keeping recall high?
- How do you guarantee no fabricated case citations?
- When would you choose agentic RAG over a well-tuned single-pass pipeline?
