<p align="center"><img src="../assets/banners/05.svg" alt="05 · AI Meeting Summarizer" width="100%"></p>

# 05 · AI Meeting / Video Summarizer — System Design

## 1. Problem
Users upload meeting recordings (up to 2 hours) or paste a link. The system produces a transcript with speakers and timestamps, a summary, decisions and action items, and lets users chat with the meeting afterwards.

## 2. Requirements
**Functional**
- Upload large audio or video files and see processing progress.
- Transcript with speaker labels, synced to the player.
- Summary, decisions and action items (owner, due date).
- Chat with a meeting, and export to Slack, Notion or email.

**Non-functional**
- 1 hour of audio is processed in under 5 minutes (p95).
- Uploads up to 2 GB that resume after failure.
- Recordings are highly sensitive: private by default, with retention policies.
- Each pipeline stage can be retried on its own.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Uploads/day | 30k meetings, avg 45 min | 22.5k hours of audio/day |
| Raw video | ~500 MB/hour | **~11 TB/day ingress** (delete after N days) |
| Extracted audio | ~30 MB/hour (Opus) | ~700 GB/day |
| STT | 22.5k h/day | **Biggest cost line**, roughly $0.2–0.4/hour |
| Transcript tokens | ~10k tokens/hour | 225M tokens/day into the LLM |
| ffmpeg CPU | ~1 min CPU / hour audio | ~375 CPU-hours/day → small autoscaled pool |

**Takeaway:** the system is heavy on storage and bandwidth, and bursty. The API must never proxy the files. Use direct-to-storage uploads and a multi-stage async pipeline.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client] -->|1 presign| API[API Service]
  C -->|2 multipart upload| OBJ[(Object Storage)]
  OBJ -->|3 upload-complete event| EV[Event Bus]
  EV --> ORCH[Pipeline Orchestrator<br/>DAG of jobs]
  ORCH --> MQ[(Queues per stage)]
  MQ --> MX[Media Workers: ffmpeg]
  MQ --> TX[Transcription Workers]
  TX --> STT[STT API - diarization]
  MQ --> SX[Summarization Workers]
  SX --> LLM[LLM API]
  MQ --> EX[Embedding Workers]
  EX --> VDB[(Vector index)]
  MX & TX & SX --> OBJ
  ORCH --> DB[(MongoDB: meetings, summaries)]
  ORCH -->|progress| PS[(Pub/Sub)] --> API -->|SSE| C
  C -->|chat| API --> RAG[RAG Service] --> VDB
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Upload flow | Presigned **multipart** upload. The browser sends chunks straight to storage and can resume |
| Pipeline orchestrator | Runs the stage DAG: `extract_audio → transcribe → (summarize ∥ embed) → notify`. Keeps per-stage status |
| Media workers | ffmpeg converts to mono 16 kHz Opus and normalizes loudness. CPU-bound, so they get their own pool |
| Transcription workers | Long audio is split into ~10-minute segments sent in parallel to STT, then stitched with time offsets and speaker labels kept consistent |
| Summarization workers | Map-reduce over the transcript (see below) |
| RAG service | Reuses the project 02 design to chat over transcript chunks |

## 6. Pipeline flow
<!-- archify:05-pipeline-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/05-pipeline-flow-dark.svg">
  <img src="../diagrams/svg/05-pipeline-flow-light.svg" alt="Pipeline flow: Upload → Object created → Extract audio → Transcribe → Summarize ∥ embed → Done">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Client->>API: presign
  Client->>Storage: upload parts
  Storage->>Orchestrator: object created
  Orchestrator->>Media: extract audio
  Media-->>Orchestrator: audio.opus
  Orchestrator->>STT: segments in parallel
  STT-->>Orchestrator: segments + speakers
  par
    Orchestrator->>LLM: map-reduce summary
  and
    Orchestrator->>Embed: chunk + embed transcript
  end
  Orchestrator-->>Client: SSE progress → done
```

</details>
<!-- /archify:05-pipeline-flow -->

## 7. Deep dives
**Map-reduce summarization (long context)**
- **Map:** for each ~10-minute window, extract notes: key points, decisions and candidate action items with timestamps.
- **Reduce:** merge the notes into the final JSON `{summary, decisions[], actionItems[{task, owner, due, ts}], topics[]}`.
- *Why not one huge prompt?* A long-context model works for one hour. Map-reduce bounds latency, runs in parallel and keeps timestamps traceable.

**Speaker identity**
- Diarization only gives `Speaker 1`, `Speaker 2` and so on. Real names are mapped using calendar attendees or when the user renames a speaker, and that mapping is applied to the summary afterwards.

**Progress UX**
- Each stage reports a weight: audio 10%, STT 60%, summary 20%, embed 10%. The orchestrator publishes the combined percentage.

## 8. Data and storage
| Data | Store | Why |
|---|---|---|
| Raw video/audio | Object storage + lifecycle rule (delete raw after 30 days) | Large blobs, cheap |
| Transcript segments | Object storage as JSON, with an index in Mongo | Can exceed Mongo's 16 MB document limit |
| Meeting, summary, action items | MongoDB | Queried by the UI |
| Transcript chunks + vectors | Vector index | Chat over the meeting |

## 9. Scaling
- Each stage has its own queue and autoscaling: media on CPU, STT and LLM on the provider's rate limit.
- Priority queues let paid plans jump ahead.
- Cache by content hash: re-uploading the same file skips everything.

## 10. Reliability
- Stage outputs are stored before the next stage starts. A retry resumes from the failed stage, not from scratch.
- STT provider adapter: fail over to a second provider if one is down.
- Poison files (corrupt media) are detected in ffmpeg and fail fast with a clear message.

## 11. Security and privacy
- A private bucket, presigned GETs that expire in minutes, and per-tenant encryption keys for the enterprise tier.
- Retention policies per workspace. A hard delete removes the files, transcript and vectors.
- Consent notice: whoever uploads confirms they have permission to record.

## 12. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Direct-to-storage upload | Upload through the API | The API stays small. No 2 GB requests tying up Node processes |
| Event-driven DAG | One long job | Stages retry independently and scale per resource type |
| STT API | Self-hosted Whisper on GPUs | No GPU operations to run. Self-hosting becomes cheaper above ~50k hours/month |

## Real-world use cases
- Sales call notes and CRM updates
- Daily standups and project meetings: decisions and action items
- Lecture recordings → notes and quizzes
- Podcast and YouTube creators: show notes and chapters

## How to implement it for real
- Data: your own meetings (with everyone's consent), Creative-Commons-licensed lectures or podcasts, or a public meeting corpus such as AMI
- MVP: presigned upload → ffmpeg → STT → map-reduce summary → action items with timestamps
- Show it off: a 1-hour recording processed end-to-end with a progress bar and a synced transcript
