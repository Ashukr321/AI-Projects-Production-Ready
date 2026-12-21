<p align="center"><img src="../assets/banners/33.svg" alt="33 · Citizen Services Helpdesk" width="100%"></p>

# 33 · Multilingual RAG — Citizen Services Helpdesk (Indian Languages) — Senior System Design

> **RAG pattern: Cross-lingual RAG.** Government scheme documents are mostly in English and Hindi, but citizens ask in Tamil, Marathi, Bengali, Hinglish, by voice and on WhatsApp. The system must **retrieve across languages** (a Tamil question matched to an English document) and **answer in the user's language and script**, on low-end phones with poor connectivity.

## 1. Context
- A state or central government portal for welfare schemes, certificates and grievances, with 2,000+ scheme documents.
- 10M potential users. Many are first-time internet users who prefer voice and WhatsApp over apps.
- Accuracy and inclusiveness matter: wrong eligibility information can deny people benefits.

## 2. Requirements and SLOs
**Functional:** ask in 10+ Indian languages (text or voice), get answers in the same language with a link to the official source, an eligibility checker, an application status lookup (tool), and escalation to a human helpdesk.

| SLO | Target |
|---|---|
| Cross-lingual retrieval recall@5 | ≥ 85% for every supported language, **measured per language** |
| WhatsApp reply latency | p95 ≤ 6 s (text), ≤ 10 s (voice) |
| Answer language match | ≥ 99% replies in the user's language and script |
| Cost | ≤ ₹0.50 per query at scale |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Queries | 1M/day, with spikes at scheme deadlines |
| Voice share | ~40% → speech-to-text and TTS in Indian languages is a major cost |
| Cache potential | Very high: thousands ask "PM-KISAN eligibility". Cache answers per (scheme, intent, language) |

## 4. Architecture
```mermaid
flowchart LR
  WA[WhatsApp Business API] --> GW[Channel Gateway]
  WEB[Web / IVR] --> GW
  GW --> LID[Language ID + script detect<br/>Hinglish / romanized handling]
  GW -->|voice| STT[Indic STT]
  LID --> QN[Query normalizer: transliterate,<br/>optional translate to English pivot]
  QN --> RET[Retriever: multilingual embeddings<br/>+ English pivot BM25]
  RET --> IDX[(Index: scheme chunks in original +<br/>English, metadata: state, scheme, date)]
  RET --> ANS[LLM: answer in user's language<br/>quote source, simple words]
  ANS --> TOOL[Tools: eligibility rules engine,<br/>application status API]
  ANS --> TTS[Indic TTS for voice replies]
  ANS --> GW
  GW --> ESC[Human helpdesk handoff]
  ANS --> CACHE[(Answer cache: scheme+intent+lang)]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Language handling | Detect language **and** script (Hindi in Devanagari vs romanized Hinglish). Transliterate before embedding |
| Dual retrieval | Multilingual embeddings for direct cross-lingual matching, plus an English-pivot translation for BM25. Fused with RRF. Pivot translation fixes rare-language embedding weaknesses |
| Eligibility engine | Scheme rules (income < X, land < Y, category) encoded as **deterministic rules**, not LLM judgment. The LLM only collects inputs conversationally |
| Answer style | Short, simple vocabulary, numbered steps, official link. A readability check per language |
| WhatsApp constraints | 24-hour session window, template messages for proactive updates, media handling for voice notes |

## 6. Deep dives
1. **Per-language evaluation.** Average metrics hide failures in low-resource languages. Keep a test set per language (built with native speakers), track recall and answer quality per language, and block a release if any language regresses.
2. **Translation pivot vs native.** Pivoting through English is robust but loses nuance and adds latency. Use native retrieval when confidence is high, and the pivot as a fallback or fusion.
3. **Cost at a million queries per day.** Answer caching, small models for language ID and routing, the large model only for the answer, voice compressed (Opus) over WhatsApp.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Code-mixed query misrouted | Romanized-text detector, a Hinglish-aware model, ask a clarifying question |
| Outdated scheme rule | Source documents carry effective dates. Nightly sync from official portals. "Last updated" shown |
| Misinformation risk | Answers only from official sources. Unsure → human helpdesk |

## 8. Real-world use cases
- **Government:** scheme helpdesks (agriculture, pensions, scholarships), municipal grievance bots, RTI guidance.
- **Banking and fintech in Bharat:** loan and insurance FAQs in regional languages over WhatsApp.
- **Agritech:** crop advisory Q&A from agriculture department documents.
- **Telecom and e-commerce support** for Tier-2/3 cities.

## 9. How to implement it for real
- **Data:** public scheme pages and PDFs from official government portals (e.g. myScheme, state portals). Respect each site's terms of use.
- **Models:** a multilingual embedding model (check language coverage), an LLM with good Indic support, Indic STT/TTS (e.g. AI4Bharat open models or a cloud speech API).
- **MVP:** MERN web chat + WhatsApp sandbox (Meta Cloud API test number). Three languages (Hindi, Marathi, Tamil), 20 schemes, an eligibility rules engine for 3 schemes, per-language eval sheet.
- **Show it off:** a voice note in Tamil that gets a Tamil voice answer citing an English document.

## 10. Questions a senior interviewer will ask
- How do you evaluate quality in 10 languages when your team speaks two?
- Pivot translation vs multilingual embeddings: trade-offs?
- How do you design within WhatsApp's 24-hour messaging window and template rules?
