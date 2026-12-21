<p align="center"><img src="../assets/banners/32.svg" alt="32 · Clinical Guidelines Assistant" width="100%"></p>

# 32 · High-Assurance RAG — Clinical Guidelines Assistant — Senior System Design

> **RAG pattern: Regulated / high-assurance RAG.** Doctors and nurses ask about dosing, contraindications and treatment protocols from approved hospital guidelines and drug formularies. In healthcare, **"I don't know" is a correct answer and a confident wrong answer can harm a patient**. The design is about abstention, verification, version control of sources, and audit, more than about retrieval quality.

## 1. Context
- A hospital network with 300 internal protocols, national treatment guidelines and a drug formulary, updated monthly.
- Users are clinicians at the bedside. The assistant is decision support, **not** diagnosis.
- Regulated: patient-data privacy (HIPAA / India's DPDP Act), clinical governance sign-off, full audit trail.

## 2. Requirements and SLOs
**Functional:** Q&A over approved sources only, answers quoting exact guideline text with version and date, explicit abstention, dosing calculator in code, feedback to the clinical governance team.

| SLO | Target |
|---|---|
| Unsupported-claim rate | **≈ 0**. Every sentence traces to an approved source passage |
| Abstention when not covered | ≥ 95% on out-of-scope benchmark questions |
| Source currency | Superseded guideline versions are never cited |
| Latency | p95 ≤ 5 s |

## 3. Architecture
```mermaid
flowchart LR
  GOV[Clinical governance: approve source versions] --> SRC[(Approved Source Registry<br/>docId, version, effective dates)]
  SRC --> ING[Ingest: section-aware chunking,<br/>tables, dosing rules extraction]
  ING --> IDX[(Index - current versions only)]
  ING --> RULES[(Structured dosing tables)]
  U[Clinician] --> API[Query API] --> PII[PHI scrubber: strip patient identifiers]
  PII --> RET[Retriever + reranker] --> IDX
  RET --> GATE{Evidence sufficient?<br/>score + coverage check}
  GATE -->|no| ABS[Abstain: "Not covered in approved guidelines" + links]
  GATE -->|yes| GEN[LLM: answer ONLY with quoted passages]
  GEN --> VER[Verifier: each sentence entailed by a cited passage?]
  VER -->|fail| ABS
  VER --> CALC[Dose math via code from RULES, never LLM]
  CALC --> OUT[Answer + quotes + version + disclaimer]
  OUT --> AUD[(Immutable audit log)]
```

## 4. Key components
| Component | Senior-level concern |
|---|---|
| Approved source registry | Only governance-approved versions are indexed. A new version atomically replaces the old in the index (blue/green index alias) |
| Evidence gate | Abstains if the top passages score below a calibrated threshold or don't cover the question's key entities (drug, condition, population) |
| Quote-first generation | The answer is mostly verbatim quotes with minimal connecting text. The model is forbidden from adding knowledge not in the quotes |
| Verifier | Sentence-level entailment check against the cited passages. Any failure leads to abstention, never to "best effort" |
| Dose calculator | Weight- or renal-adjusted doses computed by deterministic code from structured tables, shown with the formula |
| Audit | Question (PHI-scrubbed), sources, versions, answer, model version, user. Kept for clinical governance review |

## 5. Deep dives
1. **Calibrating abstention.** Build a test set with in-scope and deliberately out-of-scope questions. Tune the gate threshold for near-zero unsupported answers, accepting more abstentions. Report both rates to governance.
2. **Version safety.** Indexes are built per approved release and swapped by alias. A rollback is an alias swap. Each answer records the release id.
3. **Clinical evaluation.** Clinicians review a sample weekly. Any harmful-answer report triggers an incident process, root cause analysis, and an addition to the regression set.

## 6. Failure modes
| Failure | Mitigation |
|---|---|
| Retrieval misses the relevant section | Abstain rather than answer from model memory, and log it as a gap for the governance team |
| Patient data typed into the question | PHI scrubber before the LLM, and an LLM vendor with a business associate agreement / zero retention |
| Outdated guideline cited | Only current versions are indexed. The version is shown in every answer |

## 7. Real-world use cases
- **Hospitals:** bedside protocol lookup (sepsis bundles, antibiotic policies, ICU protocols).
- **Pharmacies:** drug interaction and dosing reference from the approved formulary.
- **Insurance / TPA:** claim-policy rule lookup with exact clause citation.
- **Any compliance-heavy domain** (aviation maintenance, banking KYC policies, government schemes) where wrong answers are costly and abstention beats guessing.

## 8. How to implement it for real
- **Data:** publicly available clinical guidelines (WHO guideline documents, India's National Health Mission / ICMR standard treatment guidelines). Download PDFs, treat them as the "approved" corpus with version metadata.
- **MVP:** MERN + Atlas Vector Search, an evidence gate, quote-first prompting, a verifier pass, and an abstention UI. A small dosing table as JSON with a code calculator.
- **Eval:** 50 in-scope + 20 out-of-scope questions, reporting the unsupported-answer and abstention rates. Those two numbers are the story you tell in interviews.
- Label it clearly as a **demo, not medical advice**.

## 9. Questions a senior interviewer will ask
- How do you measure and minimize hallucination to near zero?
- How do you decide when to abstain, and how do you tune that threshold?
- How do you roll out a new guideline version safely?
