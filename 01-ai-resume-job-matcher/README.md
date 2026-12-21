<p align="center"><img src="../assets/banners/01.svg" alt="01 · AI Resume ↔ Job Matcher" width="100%"></p>

# 01 · AI Resume ↔ Job Matcher — System Design

## 1. Problem
A job seeker uploads a resume and a job description. The system returns a match score with reasons, the skills that match and the ones that are missing, and resume bullets rewritten for that job.

## 2. Requirements
**Functional**
- Upload a resume (PDF/DOCX) and submit a job description.
- Return a 0–100 match score, matched skills, missing skills and rewritten bullets.
- Keep a history of past analyses for each user.

**Non-functional**
- Analysis finishes in under 30 s (p95). The upload API responds in under 300 ms.
- Scoring is explainable and repeatable: the same inputs give the same score.
- Cost per analysis stays under $0.02.
- Resumes are PII, so they are encrypted at rest and never logged.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| DAU | 20k | |
| Analyses / user / day | 3 | 60k/day ≈ **0.7 req/s avg, ~7 req/s peak** |
| LLM calls / analysis | 3 (extract resume, extract JD, rewrite) | 180k LLM calls/day |
| Tokens / analysis | ~6k in, ~1.5k out | |
| Storage / resume | 200 KB file + 20 KB parsed | 60k × 220 KB ≈ **13 GB/day** in object storage. Mongo grows ~1.2 GB/day |

**Takeaway:** traffic is low, but each request is slow and costly. The bottleneck is LLM latency, cost and rate limits, not the web tier. So the design is **async + cache**.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client SPA] --> LB[Load Balancer / API Gateway]
  LB --> API[API Service - stateless]
  API --> DB[(MongoDB)]
  API --> OBJ[(Object Storage)]
  API --> Q[(Job Queue - Redis/BullMQ)]
  Q --> W[Analysis Workers]
  W --> CACHE[(Redis Cache)]
  W --> LLM[LLM API]
  W --> EMB[Embedding API]
  W --> DB
  W -->|status event| PS[(Redis Pub/Sub)] --> API -->|SSE| C
```

## 5. Core components
| Component | Responsibility | Why separate |
|---|---|---|
| API service | Auth, upload, create job, read results | Fast and stateless, so it scales horizontally |
| Object storage | Original files | Keeps large blobs out of the DB |
| Queue | Buffers analysis jobs, retries | Absorbs spikes and protects the LLM rate limit |
| Analysis workers | Parse → extract → match → score → rewrite | Slow, CPU- and IO-bound work, scaled separately from the API |
| Cache | Parsed resume/JD keyed by content hash | Re-analysing the same resume against 10 jobs costs the extraction once |
| LLM gateway (in worker) | Retries, timeouts, JSON schema validation, token metering | One place to control cost and failures |

## 6. Request flow
<!-- archify:01-request-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/01-request-flow-dark.svg">
  <img src="../diagrams/svg/01-request-flow-light.svg" alt="Analysis request flow: Analysis queued → Extract JSON → Match skills → Score → Rewrite bullets → Result over SSE">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant Q as Queue
  participant W as Worker
  C->>A: POST /analyses (resumeId, jobId)
  A->>A: quota check
  A->>Q: enqueue (idempotency key = hash(resume, jd))
  A-->>C: 202 {analysisId}
  C->>A: GET /analyses/:id/events (SSE)
  W->>Q: dequeue
  W->>W: cache hit? else LLM extract → JSON
  W->>W: embed skills → similarity match
  W->>W: deterministic score
  W->>W: LLM rewrite bullets
  W->>A: publish done
  A-->>C: SSE: result
```

</details>
<!-- /archify:01-request-flow -->

## 7. Deep dive: matching and scoring
- **Extraction (LLM):** turns free text into a strict JSON schema, which is validated. If validation fails, the call is retried once with the validation error added to the prompt.
- **Skill matching (embeddings, not the LLM):** cosine similarity above about 0.8 counts as a match, so "ReactJS" matches "React.js". This is cheap, fast and deterministic.
- **Score (plain code, not the LLM):** a weighted formula: required skills 60%, nice-to-have 15%, years of experience 15%, seniority 10%.
  - *Trade-off:* asking the LLM for a score is simpler, but the number changes between runs and can't be explained. A formula can be tested and audited.
- **Rewrite (LLM):** the prompt forbids inventing experience. The output is limited to rephrasing facts already in the resume.

## 8. Data model
- **MongoDB:** the documents are naturally nested (parsed resume) and the schema evolves.
  - `users`
  - `resumes {userId, fileKey, contentHash, parsed}`
  - `jobs {userId, contentHash, parsed}`
  - `analyses {userId, resumeId, jobId, status, score, matched[], missing[], rewrites[], tokens, cost}`
- Indexes: `analyses(userId, createdAt desc)`, `resumes(contentHash)`.

## 9. API
| Endpoint | Notes |
|---|---|
| `POST /resumes` | Returns a presigned upload URL, or accepts a multipart upload with a 5 MB limit |
| `POST /jobs` | Job description text |
| `POST /analyses` | Returns 202 with an id. Idempotent |
| `GET /analyses/:id` | Result |
| `GET /analyses/:id/events` | SSE progress |

## 10. Scaling and bottlenecks
- **LLM rate limit:** total worker concurrency must stay at or below the provider's limit. The queue holds the overflow.
- **Hot users or abuse:** a per-user quota (token bucket in Redis) is checked at the API, before the job is queued.
- **Cost:** the content-hash cache, the cheaper model for extraction and the stronger model only for rewriting.

## 11. Reliability
- Jobs are retried with exponential backoff. After 3 failures they go to a dead-letter queue and the analysis is marked `failed` with a reason.
- Workers are idempotent: they write by `analysisId`, so a retried job doesn't create duplicates.
- If the LLM provider is down, the system still returns the score and skill gaps, and marks rewrites "unavailable". This is graceful degradation.

## 12. Security and privacy
- MIME type and size are validated. Files are parsed in the worker, never executed.
- Storage is encrypted at rest. Download URLs are presigned and short-lived.
- PII is redacted from logs. Users can delete their data, which removes both files and DB rows.

## 13. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Async queue + SSE | Synchronous request | LLM calls take 10–30 s. A synchronous request would tie up connections and time out at the load balancer |
| Score in code | Score from the LLM | Explainable and stable |
| Embedding match | Exact string match | Handles synonyms and spelling variants |

## Real-world use cases
- Job portals and ATS tools: auto-screen and rank applicants for a role
- College placement cells: match student resumes to campus drives
- Recruitment agencies: shortlist candidates and explain why
- Career coaching apps: resume tailoring for each application

## How to implement it for real
- Data: public resume and job-posting datasets on Kaggle, plus your own resume against real job descriptions
- MVP: upload resume + paste JD → score, skill gaps, rewritten bullets; history page
- Show it off: run it on 20 real JDs you're applying to and track your interview call rate
