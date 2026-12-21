<p align="center"><img src="../assets/banners/27.svg" alt="27 · Field Technician Assistant" width="100%"></p>

# 27 · Multimodal RAG — Field Technician Assistant — Senior System Design

> **RAG pattern: Multimodal RAG (text + images + tables + diagrams).** Equipment manuals hold the answer in **wiring diagrams, exploded part drawings, torque tables and photos**, not in paragraphs. A technician on site snaps a photo of a machine panel and asks "which fuse do I replace?" The system has to retrieve across images and tables, not only text.

## 1. Context
- An industrial OEM with 40k manuals (PDF, scanned, multi-language), 200k diagrams, and service bulletins.
- Technicians use mobile phones, often with poor connectivity and dirty hands, so voice and camera input matter.
- A wrong torque value or part number causes equipment damage or injury.

## 2. Requirements and SLOs
**Functional:** ask by text, voice or photo. Answers show the exact diagram or table region with the citation. Part-number lookup, offline mode for recent manuals, feedback.

| SLO | Target |
|---|---|
| Numeric accuracy (torque, part numbers) | **Answers come from a cited table cell, never generated** |
| Latency | p95 ≤ 6 s on 4G |
| Photo → correct manual or model identification | ≥ 90% top-3 |
| Offline | The last 30 days of used manuals available offline |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Pages | 40k manuals × 300 pages = 12M pages |
| Parsed elements | ~60M (text blocks, tables, figures) |
| Ingestion | Layout model + vision LLM captioning per figure. **One-time, but expensive (~$0.01/figure)** |
| Queries | 30k technicians × 10/day = 300k/day |

## 4. Architecture
```mermaid
flowchart TB
  PDF[Manuals PDF/scans] --> LP[Layout Parser: detect text, tables,<br/>figures, captions, page coords]
  LP --> TXT[Text chunks]
  LP --> TAB[Tables → structured JSON<br/>+ text serialization]
  LP --> FIG[Figures → crops]
  FIG --> CAP[Vision LLM: caption, labels,<br/>part numbers via OCR]
  TXT & TAB & CAP --> EMB[Text embeddings]
  FIG --> IEMB[Image embeddings - CLIP-style]
  EMB --> VI[(Text vector index)]
  IEMB --> II[(Image vector index)]
  TAB --> TS[(Table store: queryable cells)]
  M[Mobile: text/voice/photo] --> API[Query API]
  API --> QP[Query processor: photo → image search<br/>+ model ID; text → hybrid]
  QP --> VI & II & TS
  QP --> RR[Multimodal rerank] --> ANS[Vision LLM answer:<br/>text + highlighted figure region]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Layout parsing | Element type and **bounding box** per page, so the app can highlight the exact source region |
| Table handling | Tables stored as structured cells, plus a serialized text version for retrieval. Numeric answers are **looked up from cells** after retrieval |
| Figure indexing | Two paths: a vision-LLM caption (text search) and image embeddings (photo-to-diagram search). Part labels are OCR'd from callouts |
| Photo query | A technician's photo goes to image search over figures and product photos, which identifies the model and narrows to its manuals |
| Answer composer | A vision LLM gets the retrieved crops + text and must cite element IDs. The UI renders the crop with a highlight |

## 6. Deep dives
1. **Parse quality decides everything.** Scanned, rotated and two-column pages break naive PDF parsing. Run a parse-quality score per page and route low scores to vision-based parsing.
2. **Numbers must never be generated.** The LLM picks the row and column. Code fetches the cell value and shows the table crop. Generated numbers are blocked by a validator that compares against the source cells.
3. **Version control of manuals.** A service bulletin supersedes a manual section, so retrieval has to prefer the latest revision for that serial-number range.
4. **Offline mode.** Precomputed on-device embeddings and a small local index for pinned manuals. Answers are degraded but cited.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Photo too blurry or wrong model identified | Ask a clarifying question or for a serial-number photo |
| Table split across pages | Merge tables in the parser using header continuity |
| Superseded instructions shown | Revision-aware ranking, "superseded" banner |

## 8. Evolution path
**v1:** text-only RAG over parsed PDFs → **v2:** tables as cells + figure captions + highlighting → **v3:** photo queries, image embeddings, offline, voice.

## Real-world use cases
- Field service: HVAC, elevators, solar, telecom towers
- Automotive and two-wheeler repair workshops
- Aviation and industrial maintenance
- Appliance customer support

## How to implement it for real
- Data: publicly available product manuals (check each manufacturer's terms) or repair guides from iFixit (check its license)
- MVP: layout parsing, tables as cells, figure captions, answers that highlight the source region
- Show it off: a photo-to-answer demo, and numeric answers always pulled from table cells

## 9. Questions a senior interviewer will ask
- How do you retrieve a diagram when the question doesn't mention its caption?
- How do you guarantee numeric correctness in answers?
- What's your ingestion cost and throughput for 12M pages, and how do you re-run it when the parser improves?
