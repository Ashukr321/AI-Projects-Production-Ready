<p align="center"><img src="../assets/banners/30.svg" alt="30 · Lecture Video Search" width="100%"></p>

# 30 · Video RAG — Search Inside a Video Library — Senior System Design

> **RAG pattern: Video / temporal multimodal RAG.** An ed-tech or enterprise video library (lectures, trainings, all-hands) where users ask "where does the professor explain backpropagation with the whiteboard diagram?" The answer is **a timestamped clip**. Retrieval combines speech (transcript), what's on screen (slides, whiteboard, code) and the scene structure.

## 1. Context
- 500k hours of video, growing by 2k hours/day.
- Questions about both what was said and what was shown.
- Users want to jump straight to the moment, then ask follow-ups about the lecture.

## 2. Requirements and SLOs
**Functional:** natural-language search returning ranked clips (start–end), a Q&A answer citing clips, per-course scoping, "summarize this lecture", chapters.

| SLO | Target |
|---|---|
| Processing time | 1 hour of video searchable ≤ 30 min after upload |
| Clip precision | Top-3 clip contains the answer ≥ 85% (benchmark) |
| Search latency | p95 ≤ 1.5 s. Q&A ≤ 6 s |
| Processing cost | ≤ $0.30 per video hour |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Video | 2k h/day new |
| STT | 2k h/day → main cost after vision |
| Frames | Sample 1 frame / 2–5 s **only at scene changes** → ~400 keyframes/hour, not 3,600 |
| Vision captioning | Only for keyframes with text or diagrams (OCR density check) → ~100/hour |
| Segments | ~60 segments/hour × 500k h = 30M segments |

## 4. Architecture
```mermaid
flowchart TB
  UP[Video upload] --> OBJ[(Object storage)]
  OBJ --> PIPE[Processing DAG - per video]
  PIPE --> AUD[Audio → STT with word timestamps]
  PIPE --> SCN[Scene/shot detection → keyframes]
  SCN --> OCR[OCR on slides/whiteboard/code]
  SCN --> VCAP[Vision LLM caption for<br/>diagram-heavy keyframes]
  AUD & OCR & VCAP --> SEG[Segmenter: align speech + visuals<br/>into ~30–90s topical segments]
  SEG --> EMB[Embeddings: text + keyframe image]
  EMB --> IDX[(Segment index: vectors + BM25<br/>videoId, start, end, course)]
  SEG --> CHAP[Chapter + summary generator - LLM]
  U[User] --> API[Search / Q&A API] --> RET[Hybrid retrieval + rerank] --> IDX
  RET --> ANS[LLM answer citing clips]
  ANS --> PLAYER[Player jumps to timestamp]
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Processing DAG | Stages (STT, scene detection, OCR, captioning) run in parallel and retry independently, as in project 05, scaled per resource type (GPU vs CPU vs API) |
| Smart frame sampling | Scene change + OCR-density gating cuts vision cost ~30× compared with captioning every second |
| Segmenter | Builds topical segments by aligning transcript sentences with the slide in view (slide changes are strong boundaries). Segments are the retrieval unit |
| Multi-vector segments | Each segment has transcript, on-screen-text and image vectors. A fused score handles "the diagram where…" queries |
| Clip answer | The LLM must cite `(videoId, start, end)`. The UI plays from `start`, highlights the transcript, and shows the keyframe |

## 6. Deep dives
1. **Retrieval unit size.** Too short and context is lost, too long and the jump is imprecise. Topical segments plus a word-level timestamp to refine the start point inside the segment.
2. **Cost model per video hour.** STT ~$0.15 + selective vision ~$0.08 + embeddings ~$0.01 + summaries ~$0.03 ≈ $0.27. The dial is frame-selection aggressiveness.
3. **Reprocessing.** Better models arrive over time. The pipeline is versioned per stage, so only that stage is re-run (for example captions only) across the library, as a background backfill.

## 7. Failure modes
| Failure | Mitigation |
|---|---|
| Heavy accents or domain jargon break STT | Custom vocabulary per course (course glossary), OCR text used as hints |
| Slides change but speech doesn't | Visual-only segment boundaries supported |
| Long-video processing failure midway | Checkpoint per stage and chunk. Resume, don't restart |

## 8. Evolution path
**v1:** transcript-only RAG with timestamps → **v2:** scene detection + OCR + segments → **v3:** vision captions, image vectors, chapters, cross-video "learning path" answers.

## Real-world use cases
- Ed-tech platforms with large lecture libraries
- Corporate training and all-hands archives
- Media and news video archives
- Podcast and webinar search

## How to implement it for real
- Data: openly licensed lecture videos (e.g. MIT OpenCourseWare under its Creative Commons terms) or your own recordings
- MVP: STT with timestamps + scene keyframes + OCR → topical segments → search returning playable clips
- Show it off: a query about a diagram that only exists on screen, answered with the exact timestamp

## 9. Questions a senior interviewer will ask
- How do you keep vision costs bounded for 2k hours/day?
- What is your retrieval unit, and how did you choose it?
- How do you re-process 500k hours when a better captioning model ships?
