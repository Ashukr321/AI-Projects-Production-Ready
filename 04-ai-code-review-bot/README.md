<p align="center"><img src="../assets/banners/04.svg" alt="04 · AI Code Review Bot" width="100%"></p>

# 04 · AI Code Review Bot — System Design

## 1. Problem
A GitHub App that reviews every pull request automatically. It reads the diff, finds bugs, security issues and performance problems with an LLM, and posts inline comments. Teams can add custom rules and see review history and quality metrics.

## 2. Requirements
**Functional**
- Install it on repos. Review on PR opened or updated.
- Post inline comments on changed lines, plus a summary.
- Custom rules per repo, and a 👍/👎 feedback signal on comments.

**Non-functional**
- Review posted within 3 minutes of a push (p95).
- Low noise: precision matters more than recall.
- Never leak or keep source code beyond processing. Secrets are handled safely.
- Handle bursts, such as a monorepo push storm.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Installations | 5k orgs, 50k repos | |
| PR events/day | 200k (open + sync) | **~2.3/s avg, ~25/s peak** (working hours) |
| Files/PR | 8 reviewable | 1.6M file reviews/day |
| Tokens/file | ~4k in, 500 out | ~7B tokens/day: **cost is the main constraint** |
| GitHub API | ~6 calls/PR | 1.2M calls/day, spread across installation tokens |

**Takeaway:** webhooks must be acknowledged instantly and processed asynchronously. Cost control (skipping files, caching, budgets) is a core feature.

## 4. High-level architecture
```mermaid
flowchart LR
  GH[GitHub] -->|webhook| ING[Webhook Ingress<br/>verify HMAC, ack 200]
  ING --> Q[(Queue: partitioned by repo)]
  Q --> ORCH[Review Orchestrator]
  ORCH --> GHC[GitHub Client<br/>installation tokens, rate limiter]
  GHC --> GH
  ORCH --> FQ[(File review fan-out)]
  FQ --> FW[File Review Workers]
  FW --> LLM[LLM API]
  FW --> CACHE[(Cache: hash(hunk+rules) → findings)]
  FW --> AGG[Aggregator: dedupe, filter, rank]
  AGG --> GHC
  AGG --> DB[(MongoDB: reviews, comments, feedback)]
  DASH[Dashboard] --> API[REST API] --> DB
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Webhook ingress | Verifies the signature, deduplicates by delivery id, enqueues, returns 200 in under 100 ms (GitHub times out at 10 s) |
| Review orchestrator | Fetches the PR files, applies the skip policy, fans out per file, **cancels a stale review when a new commit arrives** |
| File review workers | Build the prompt (rules + diff hunks with line numbers + surrounding code), call the LLM, validate the JSON findings |
| Aggregator | Drops findings on lines not in the diff or below the confidence threshold, deduplicates, caps comments per PR, posts **one** GitHub review |
| GitHub client | Per-installation token cache, respects primary and secondary rate limits |

## 6. Flow
<!-- archify:04-review-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/04-review-flow-dark.svg">
  <img src="../diagrams/svg/04-review-flow-light.svg" alt="Review flow: PR updated → Job queued → Take job → List files → Review files → Aggregate findings → Post review">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  GitHub->>Ingress: pull_request.synchronize
  Ingress->>Queue: job(repo, pr, headSha)
  Ingress-->>GitHub: 200
  Orchestrator->>Queue: take job; cancel older sha for same PR
  Orchestrator->>GitHub: list files + patches
  Orchestrator->>Workers: fan-out N files
  Workers->>LLM: review hunk(s)
  Workers-->>Aggregator: findings
  Aggregator->>GitHub: create review (inline comments)
  Aggregator->>DB: store review + metrics
```

</details>
<!-- /archify:04-review-flow -->

## 7. Deep dives
**Large-diff handling**
- Skip lockfiles, generated, vendored and binary files, and files with more than 1,000 changed lines.
- Split by hunk, and include ±30 lines of surrounding context so the model understands the code.
- Set a per-PR token budget. Prioritize files by risk (auth, payments, SQL, new files).

**Noise control**
- The model returns `{line, severity, message, confidence}`, and only findings with confidence ≥ 0.7 are posted.
- At most 15 comments per PR. Style nits are off by default.
- Feedback loop: the 👍 rate per severity and per rule tunes the thresholds.

**Idempotency and ordering**
- The job key is `repo#pr@sha`. Queue partitioning by repo keeps events for one PR in order.
- A newer commit marks the older job cancelled, so outdated reviews aren't posted.

## 8. Data model
- `installations {githubId, account, plan, monthlyTokenBudget}`
- `repos {installationId, fullName, enabled, rules[]}`
- `reviews {repoId, pr, headSha, status, files, tokens, costUsd, durationMs}`
- `comments {reviewId, path, line, severity, message, githubCommentId, feedback}`
- **No source code is stored.** Only metadata and the comment text.

## 9. Scaling
- Ingress is tiny and stateless, so it autoscales.
- File workers autoscale on queue depth. Concurrency is capped globally to fit the LLM rate limit.
- A finding cache keyed on hash(hunk + rules + model version) makes re-pushes and rebases cheap.

## 10. Reliability
- Retries with backoff for GitHub 5xx and LLM errors. A dead-letter queue catches jobs that fail repeatedly.
- If some files fail, the review is still posted for the rest, with a note saying which files were skipped.
- Missed webhooks are covered by a nightly reconcile job that lists open PRs without a review for their head SHA.

## 11. Security
- HMAC verification on every webhook. The app's private key lives in a KMS or secret manager.
- Short-lived installation tokens with the least needed permissions (pull requests: write, contents: read).
- Code is sent to the LLM under a zero-retention agreement and never written to logs.

## 12. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Per-file fan-out | One prompt for the whole PR | Fits context limits, runs in parallel, and failures are isolated |
| One batched review | One comment per finding | Avoids GitHub secondary rate limits and notification spam |
| Confidence threshold | Post everything | Developers mute noisy bots |

## Real-world use cases
- Engineering teams wanting a first-pass review on every PR
- Open-source maintainers triaging outside contributions
- Bootcamps and colleges reviewing student assignments at scale
- Security teams flagging risky patterns (SQL injection, secrets)

## How to implement it for real
- Data: your own GitHub repos plus a test repo with planted bugs
- MVP: GitHub App → webhook → queue → per-file review → one PR review with inline comments
- Show it off: measure precision on 30 seeded bugs and post the 👍 rate dashboard
