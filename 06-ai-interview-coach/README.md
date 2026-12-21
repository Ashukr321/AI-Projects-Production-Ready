<p align="center"><img src="../assets/banners/06.svg" alt="06 · AI Interview Coach" width="100%"></p>

# 06 · AI Mock Interview Coach (Multi-Agent) — System Design

## 1. Problem
Candidates practise realistic interviews (DSA, system design, behavioral) for a target role. An interviewer agent asks adaptive questions, an evaluator agent scores each answer against a rubric, and a coach agent produces a final report with a study plan. Voice mode is optional.

## 2. Requirements
**Functional**
- Pick a role, seniority and round, then run a 30–45 minute live session.
- Adaptive questions and follow-ups. A code editor for coding rounds.
- A score per answer and a final report. Progress tracked over sessions.
- Voice mode: speech in, speech out.

**Non-functional**
- Interviewer response starts in under 1.5 s (text) or under 2.5 s (voice).
- Consistent grading: the same answer gets a score within ±1.
- A session survives a page refresh or network drop.
- Cost per session stays under $0.30.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Sessions/day | 40k, 35 min avg | |
| Peak concurrent | 10% of daily in peak hour, ~35 min each | **~2.5k live sessions** → 2.5k WebSockets |
| Turns/session | 10 | 400k turns/day |
| LLM calls/turn | interviewer + evaluator | ~800k calls/day + 40k reports |
| Voice | 30% sessions × 15 min speech | ~3k hours STT/day + TTS |

**Takeaway:** many long-lived, stateful real-time sessions. Latency matters most. Session state must live outside the process memory.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client: interview room] <-->|WebSocket| RT[Realtime Gateway]
  RT <--> SS[(Redis: live session state<br/>+ pub/sub)]
  RT --> ORCH[Session Orchestrator<br/>state machine]
  ORCH --> IA[Interviewer Agent]
  ORCH --> EA[Evaluator Agent]
  ORCH --> CA[Coach Agent]
  IA & EA & CA --> LLM[LLM API]
  ORCH --> QB[(Question Bank + Rubrics)]
  ORCH --> DB[(MongoDB: sessions, turns, reports)]
  C -.voice.-> STT[Streaming STT]
  ORCH -.voice.-> TTS[TTS]
  ORCH --> RQ[(Queue)] --> RW[Report Worker] --> CA
  DASH[Progress Dashboard] --> API[REST API] --> DB
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Realtime gateway | WebSocket connections, a room per session, reconnect with resume token |
| Session orchestrator | **Deterministic code**, not an LLM. Runs the state machine, timers, question count and difficulty adjustment |
| Interviewer agent | Generates the next question or follow-up from role, round, difficulty and prior turns. Streams tokens |
| Evaluator agent | Returns rubric scores as strict JSON. Temperature 0 with few-shot graded examples. A small, fast model |
| Coach agent | Runs asynchronously after the session. Writes the report and study plan from all turns and scores |
| Question bank | Seed questions per role and round, so the interviewer doesn't drift and coverage stays balanced |

**State machine**
<!-- archify:06-session-states -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/06-session-states-dark.svg">
  <img src="../diagrams/svg/06-session-states-light.svg" alt="Interview session state machine: Setup → Ask → Wait for answer → Evaluate → Wrap up → Report">
</picture>

<details>
<summary>Text version</summary>

```
SETUP → ASK → WAIT_ANSWER → EVALUATE → { FOLLOW_UP | NEXT_QUESTION | WRAP_UP } → REPORT
```

</details>
<!-- /archify:06-session-states -->

## 6. Turn flow (with latency hiding)
<!-- archify:06-turn-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/06-turn-flow-dark.svg">
  <img src="../diagrams/svg/06-turn-flow-light.svg" alt="Turn flow (with latency hiding): Answer submitted → Score + draft next → Follow-up needed? → Stream question → Persist turn">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Client->>Orchestrator: answer:submit
  par
    Orchestrator->>Evaluator: score(answer, rubric)
  and
    Orchestrator->>Interviewer: draft next question (assume continue)
  end
  Evaluator-->>Orchestrator: scores, followUpNeeded
  alt follow-up needed
    Orchestrator->>Interviewer: follow-up instead
  end
  Interviewer-->>Client: streamed question
  Orchestrator->>Redis: update live state
  Orchestrator->>Mongo: persist turn
```

</details>
<!-- /archify:06-turn-flow -->

## 7. Deep dives
**Why multiple agents instead of one big prompt**
- Each agent has its own goal, so its prompt stays short and focused. The evaluator doesn't see the interviewer's persona and stays objective.
- Each agent can use a different model: a fast, cheap one for scoring and a stronger one for the conversation.
- *Trade-off:* more calls and more coordination. That is why the orchestrator is plain code.

**Grading consistency (LLM-as-judge)**
- Rubrics are versioned, with criteria, weights and level descriptors. Temperature 0, structured output.
- A calibration set of human-graded answers runs on every prompt or model change, tracking agreement and drift.

**Adaptive difficulty**
- A rolling average of the last 3 scores: above 7 means harder, below 4 means easier. The question bank is tagged by difficulty and topic, so coverage stays balanced.

**Voice pipeline**
- Streaming STT with partial transcripts. Voice activity detection decides when the candidate has finished. TTS speaks the interviewer's text in sentence-sized pieces as they stream, so speech starts sooner.

## 8. Data model
- `users {targetRole, level}`
- `sessions {userId, role, round, status, difficulty, rubricVersion, startedAt, endedAt}`
- `turns {sessionId, idx, question, answer, code?, scores{}, feedback, latencyMs}`
- `reports {sessionId, overall, strengths[], gaps[], studyPlan[]}`
- `rubrics {round, version, criteria[]}` and `questions {role, round, topic, difficulty, text}`
- **Live state** is in Redis (`session:{id}`) with a TTL, holding the current state, timer, difficulty and recent turns.

## 9. Scaling
- Gateway nodes are scaled horizontally with the Redis adapter and sticky sessions.
- The orchestrator is stateless because all state lives in Redis, so any node can handle any turn.
- Report generation runs in a queue, off the hot path.

## 10. Reliability
- Reconnect: the client sends the session id and last turn index, and the server replays from Redis.
- If the evaluator fails, the turn is stored as "unscored" and graded later by the report worker. The interview continues.
- Hard caps on turns and duration per session prevent runaway cost.

## 11. Security and fairness
- Auth on the socket handshake (JWT). Rate limits on sessions per user per plan.
- Candidate answers and code are private. Training on them requires opt-in.
- Bias checks: rubrics score content, not accent or grammar in voice transcripts.

## 12. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Code orchestrator | An LLM "manager agent" | Predictable, testable and cheaper. The LLMs do language, the code does control |
| Redis for live state | In-memory | Survives node restarts and allows horizontal scaling |
| Parallel evaluate + next question | Sequential | Hides about 1 s of latency, at the cost of occasionally throwing away a draft |

## Real-world use cases
- Placement-prep platforms for students
- Bootcamps running mock interviews at scale
- HR pre-screening rounds (with candidate consent)
- Self-practice for your own job switch

## How to implement it for real
- Data: write your own question bank and rubrics (DSA, MERN, system design, behavioral)
- MVP: text interview with interviewer + evaluator agents, rubric scores, final report
- Show it off: use it for your own prep and show progress across sessions
