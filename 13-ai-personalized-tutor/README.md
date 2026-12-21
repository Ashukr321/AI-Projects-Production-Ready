<p align="center"><img src="../assets/banners/13.svg" alt="13 · Personalized Tutor" width="100%"></p>

# 13 · AI Personalized Tutor & Quiz Generator — System Design

## 1. Problem
Students upload course material or pick a syllabus. The platform generates lessons, flashcards and quizzes, tutors them through a Socratic chat that guides rather than giving answers, tracks how well they know each concept, and schedules reviews using spaced repetition.

## 2. Requirements
**Functional**
- Turn uploaded material (PDF, slides, video transcripts) into a concept graph, then lessons, quizzes and flashcards.
- A tutor chat grounded in the material, with hints instead of answers.
- Mastery tracking per concept, a spaced-repetition review queue, and a teacher dashboard for classes.

**Non-functional**
- Generated questions must be **correct**. A wrong answer key destroys trust.
- Tutor first token in under 1.5 s.
- Child-safe content and privacy (minors' data rules).
- Low cost per student per month, because education margins are thin.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Students | 500k MAU, 100k DAU | |
| Tutor messages | 20/DAU/day | 2M/day ≈ **~25/s avg, ~250 peak** (evening spike) |
| Content generation | 5k new courses/day × ~200 questions | 1M generated questions/day, **offline batch** |
| Quiz attempts | 3M answers/day | Mostly deterministic grading, no LLM |

**Takeaway:** **generate once, serve many times.** Content is created in batch and reused across students. Live LLM use is limited to the tutor chat and open-ended grading.

## 4. High-level architecture
```mermaid
flowchart TB
  subgraph Content pipeline - batch
    UP[Upload material] --> ING[Ingest + chunk + embed]
    ING --> CG[Concept Extractor - LLM<br/>concepts + prerequisites graph]
    CG --> QG[Question Generator - LLM]
    QG --> QV[Verifier: second LLM solves it<br/>+ checks source grounding]
    QV -->|pass| BANK[(Question Bank)]
    QV -->|fail| DROP[Discard / human review]
  end
  subgraph Learning - online
    S[Student App] --> API[API]
    API --> TUT[Tutor Service: RAG over material<br/>Socratic policy]
    TUT --> LLM[LLM - streaming]
    API --> PR[Practice Engine: pick next item<br/>by mastery + spacing]
    PR --> BANK
    API --> GR[Grader: exact match → rubric LLM<br/>for open answers]
    GR --> MM[(Mastery Model per student×concept)]
    PR --> MM
  end
  T[Teacher Dashboard] --> API
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Concept extractor | Builds a concept graph with prerequisite edges ("derivatives" needs "limits"). Drives lesson order |
| Question generator | Multiple-choice, short-answer and flashcards per concept and difficulty, each with the source chunk it came from |
| Verifier | An independent model answers the question without the key. A mismatch means it's discarded. Also checks the answer appears in the source |
| Practice engine | Picks the next item: due reviews (spaced repetition, SM-2 style) mixed with weak concepts at the right difficulty |
| Mastery model | Per student × concept, a probability of knowing it, updated after each answer (e.g. Bayesian knowledge tracing) |
| Tutor service | Retrieves material, then uses a Socratic system prompt: ask guiding questions, give a hint ladder, only reveal the answer after N attempts |

## 6. Practice flow
<!-- archify:13-practice-loop -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/13-practice-loop-dark.svg">
  <img src="../diagrams/svg/13-practice-loop-light.svg" alt="Practice loop (cycle): Pick next item → Answer → Grade → Update mastery → Pick next item">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Student->>API: next question
  API->>Practice: due reviews ∪ weakest concepts
  Practice-->>Student: question (from bank, no LLM)
  Student->>API: answer
  alt objective
    API->>Grader: exact / normalized match
  else open-ended
    API->>LLM: rubric grade + feedback
  end
  API->>Mastery: update P(known), schedule next review
```

</details>
<!-- /archify:13-practice-loop -->

## 7. Deep dives
- **Correctness by construction:** generate, then verify independently, then check against the source, then learn from students' "report error" flags. Questions with high report rates are removed automatically.
- **Cost model:** the bank is generated once per course and shared by every student taking it. Live LLM calls are only tutor chat and open-answer grading, both rate-limited per plan.
- **Pedagogy as policy:** the hint ladder (nudge → hint → worked example → answer) is enforced by the orchestrator's state, not just the prompt.

## 8. Data model
- `courses {ownerId, materialKeys[], status}`
- `concepts {courseId, name, prereqs[], chunkIds[]}`
- `questions {conceptId, type, difficulty, stem, options[], answer, sourceChunkId, verified, reportRate}`
- `attempts {studentId, questionId, correct, latencyMs, ts}`
- `mastery {studentId, conceptId, pKnown, nextReviewAt, interval, ease}`: index on `(studentId, nextReviewAt)`

## 9. Scaling and reliability
- The generation pipeline is batch work, scaled on queue depth and run off-peak for cheaper capacity.
- The practice engine is mostly DB reads, served from cache and fast.
- If the tutor LLM is down, practice and flashcards keep working, because they need no live LLM.

## 10. Safety and privacy
- Content filters on input and output. Age-appropriate system prompt.
- Data minimization for minors, parental consent flows, no student data used for training.
- Teachers see aggregate mastery, and individual detail only for their own class.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Pre-generated, verified bank | Generate questions live | Correctness, cost and latency |
| Socratic state machine | "Don't give answers" in the prompt | Prompts leak under pressure. State enforces the policy |
| Simple knowledge tracing | Deep learning models | Interpretable and works with little data |

## Real-world use cases
- Coaching institutes (JEE/NEET/UPSC) generating practice sets
- College LMS add-on: quizzes from lecture notes
- Corporate training and compliance learning
- Language learning with spaced repetition

## How to implement it for real
- Data: openly licensed textbooks (e.g. OpenStax) or public NCERT textbooks for school subjects
- MVP: upload chapter → concepts → verified question bank → practice with spaced repetition → mastery view
- Show it off: the generator-verifier discard rate, and a student mastery chart over a week
