<p align="center"><img src="../assets/banners/11.svg" alt="11 · Social Content Studio" width="100%"></p>

# 11 · AI Social Media Content Studio — System Design

## 1. Problem
Marketers and creators need on-brand posts for LinkedIn, X, Instagram and so on. The studio learns a brand's voice, generates post variants and images, schedules publishing across platforms, and reports which posts performed best, which feeds back into future generation.

## 2. Requirements
**Functional**
- A brand kit: voice samples, banned words, audience, colors and logo.
- Generate posts per platform (length and format rules), images, and hashtags.
- Calendar, approval workflow, scheduled auto-publishing, analytics sync.

**Non-functional**
- Generation in under 10 s for text and under 30 s for images.
- **Scheduled posts publish within ±1 minute of the scheduled time, exactly once.**
- Respect each platform's API rate limits and token expiry.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Workspaces | 30k | |
| Generations/day | 300k text + 50k images | ~3.5 text/s, image generation is the main cost |
| Scheduled posts/day | 150k, clustered at :00 and :30 | **~5k publishes in the same minute at peak** |
| Analytics sync | 1M published posts polled daily | Batched per platform rate limit |

**Takeaway:** two different workloads. Interactive AI generation, and a **distributed scheduler** that must be exact and absorb spikes at :00.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client: editor + calendar] --> API[API]
  API --> GEN[Generation Service]
  GEN --> BV[Brand Voice Context<br/>retrieve top past posts + rules]
  GEN --> LLM[LLM: Claude - text]
  GEN --> IMG[Image Gen API - OpenAI]
  GEN --> GR[Guardrails: banned words,<br/>length, claims check]
  API --> DB[(MongoDB: brands, posts, schedules)]
  SCH[Scheduler: due-posts poller<br/>leader-elected] --> DB
  SCH --> PQ[(Publish Queue - delayed jobs)]
  PQ --> PW[Publish Workers<br/>per-platform rate limiter]
  PW --> SOC[Social Platform APIs]
  AN[Analytics Sync Workers] --> SOC
  AN --> DB
  DB --> BV
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Brand voice context | Retrieves the brand's top-performing past posts by embedding similarity to the topic, plus its rules. They become few-shot examples. No fine-tuning needed |
| Generation service | Produces N variants per platform with format constraints. Streams text. Image generation runs async |
| Guardrails | Code checks for character limits, banned words and link rules. A small LLM checks for unsupported claims |
| Approval workflow | Draft → in review → approved → scheduled, with comments and roles |
| Scheduler | Every 30 s: `posts where scheduledAt <= now+60s and status=approved`. Each is atomically claimed (`findOneAndUpdate` status → queued) and pushed as a delayed job |
| Publish workers | OAuth token refresh, per-platform and per-account rate limits, retries, store `externalPostId` |
| Analytics sync | Pulls likes, impressions and clicks back on a schedule. Top posts feed brand voice context |

## 6. Publish flow
<!-- archify:11-publish-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/11-publish-flow-dark.svg">
  <img src="../diagrams/svg/11-publish-flow-light.svg" alt="Publish flow: Claim due posts → Delayed job → Take job at runAt → Still queued? → Publish → Published">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Scheduler->>DB: claim due posts (atomic status update)
  Scheduler->>Queue: delayed job (runAt = scheduledAt)
  Worker->>Queue: take job at runAt
  Worker->>DB: check status still 'queued' (not cancelled)
  Worker->>Platform: publish (idempotency: our postId)
  Platform-->>Worker: externalPostId
  Worker->>DB: status=published
```

</details>
<!-- /archify:11-publish-flow -->

## 7. Deep dives
- **Exactly-once publishing:** an atomic claim in the DB, plus checking for `externalPostId` before retrying, plus a platform idempotency key where supported. Double-posting is the worst failure, so retry only on errors that prove the post wasn't published.
- **Spikes at :00:** jobs are enqueued up to 60 s early as delayed jobs, so workers aren't flooded at the boundary, and a per-platform token bucket smooths the rest.
- **Feedback loop:** engagement metrics rank past posts, and the best ones become the examples for future generations.

<!-- archify:11-feedback-loop -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/11-feedback-loop-dark.svg">
  <img src="../diagrams/svg/11-feedback-loop-light.svg" alt="Content feedback loop (cycle): Generate posts → Publish → Sync analytics → Rank past posts → Generate posts">
</picture>

<details>
<summary>Text version</summary>

1. Generate posts — top posts as examples
2. Publish — scheduled, exactly once
3. Sync analytics — likes, impressions, clicks
4. Rank past posts — best ones feed the next batch

Then back to step 1 (Generate posts).

</details>
<!-- /archify:11-feedback-loop -->

## 8. Data model
- `brands {workspaceId, voiceRules, bannedWords[], assets[]}`
- `posts {brandId, platform, text, media[], status, scheduledAt, externalPostId, metrics{}}`
- `social_accounts {workspaceId, platform, encryptedTokens, expiresAt}`
- `generations {brandId, prompt, variants[], tokens, cost}`

## 9. Reliability and security
- An expired or revoked token marks the account `needs_reauth`, notifies the user and pauses its posts. It doesn't retry endlessly.
- OAuth tokens are encrypted. Only the publish workers can decrypt them.
- A missed-post sweeper finds posts that are past due and not published, and alerts.

## 10. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Few-shot from past posts | Fine-tuning per brand | Instant, cheap, and improves as data grows |
| DB poll + delayed queue | Cron per post | Scales to millions of schedules. The DB stays the source of truth |
| Retry only on proven failure | Always retry | Duplicate public posts are worse than a late one |

## Real-world use cases
- Digital marketing agencies managing many brands
- D2C brands and startups posting daily
- Creators repurposing one idea across platforms
- Personal-brand building on LinkedIn

## How to implement it for real
- APIs: platforms with open posting APIs for the demo (e.g. Bluesky or Mastodon). LinkedIn and X need app approval, so mock those first
- MVP: brand kit, multi-variant generation, calendar, scheduler with exactly-once publishing
- Show it off: schedule 50 posts in the same minute and prove none were double-posted
