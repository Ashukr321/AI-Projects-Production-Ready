<p align="center"><img src="../assets/banners/08.svg" alt="08 · AI Content Moderation" width="100%"></p>

# 08 · AI Content Moderation Service — System Design

## 1. Problem
A platform with user-generated content (posts, comments, images, profile bios) needs to detect hate speech, harassment, spam, nudity, scams and self-harm content in near real time. Uncertain cases go to a human review queue, and users can appeal.

## 2. Requirements
**Functional**
- A moderation API: content in, decision out (`allow | block | review`) with category labels.
- Per-platform policies with thresholds per category.
- A human review console, appeals, and an audit trail per decision.

**Non-functional**
- Synchronous decision in under 300 ms (p95) for text. Images can be async (under 5 s).
- High throughput, with spikes during viral events.
- Cost per item well under $0.001 on average.
- Every decision is explainable (which rule or model, and the score).

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Items/day | 50M text + 5M images | **~580 text/s avg, ~3k/s peak** |
| If every item went to a large LLM | ~$0.002/item | $100k/day: **not viable** |
| Cascade | 90% resolved by cheap layers | Only ~5M items/day reach an LLM |
| Review queue | ~0.5% → 250k/day | ~350 reviewers at 700/day each. **Reducing this is a product goal** |

**Takeaway:** a **cascade** (cheap filters → classifier models → LLM → human) is the core of the design.

## 4. High-level architecture
```mermaid
flowchart LR
  P[Platform services] -->|sync API| MG[Moderation Gateway]
  P -->|async: images/video| K[(Event Stream / Queue)]
  MG --> L1[L1: rules, blocklists,<br/>hash match, rate signals]
  L1 -->|uncertain| L2[L2: moderation classifier<br/>e.g. OpenAI moderation endpoint]
  L2 -->|grey zone| L3[L3: LLM policy judge<br/>Claude + platform policy]
  L3 -->|low confidence| HR[(Human Review Queue)]
  K --> IW[Image Workers: perceptual hash + vision model]
  IW --> L3
  MG & L3 & HR --> DEC[(Decisions DB + Audit Log)]
  DEC -->|webhook| P
  HR --> CON[Reviewer Console]
  CON --> LBL[(Labels → eval + threshold tuning)]
```

## 5. Core components
| Layer | What it does | Latency / cost |
|---|---|---|
| L1 rules | Blocklists, regex for links and phone numbers, known-bad hash matching, user reputation and rate signals | ~1 ms, free |
| L2 classifier | A fast multi-label moderation model returning per-category scores | ~50–100 ms, ~free |
| L3 LLM judge | Gets **only grey-zone items** plus the platform's written policy, and returns `{decision, category, rationale}`. Handles context, sarcasm and coded language | ~1–2 s, cents |
| Human review | Skill-based queues (language, category), SLA timers, decisions feed back as labels | minutes |
| Appeals | The user disputes, a different reviewer decides, and the decision may be overturned. The result is tracked as a quality metric | |

## 6. Flow
<!-- archify:08-moderation-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/08-moderation-flow-dark.svg">
  <img src="../diagrams/svg/08-moderation-flow-light.svg" alt="Moderation cascade: Moderate request → L1 rules → L2 classifier → L3 LLM judge → Final decision">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Platform->>Gateway: POST /moderate {text, userId, context}
  Gateway->>L1: rules + reputation
  alt clear allow/block
    Gateway-->>Platform: decision (≈5ms)
  else
    Gateway->>L2: classify
    alt scores outside grey band
      Gateway-->>Platform: decision (≈100ms)
    else grey zone
      Gateway-->>Platform: "review_pending" (content hidden/limited)
      Gateway->>L3: async LLM judge
      L3->>Queue: human review if low confidence
      L3-->>Platform: final decision webhook
    end
  end
```

</details>
<!-- /archify:08-moderation-flow -->

## 7. Deep dives
**Grey band thresholds**
- Each category has `allowBelow` and `blockAbove` thresholds, and anything between goes to L3. Each platform tunes its own: a kids' app is stricter.
- Thresholds are tuned from reviewer labels to hit a precision and recall target per category.

**Policy as data**
- Each platform's policy is stored as versioned text plus examples, and the LLM judge prompt includes it. Changing the policy doesn't require a deploy.
- Every decision records `policyVersion` and `modelVersion`, so it can be audited and replayed.

**Adversarial users**
- Text is normalized before checks: leetspeak, Unicode look-alike characters, zero-width characters.
- Image hashes are robust to crops and re-encoding. Signals include account age and posting velocity.

## 8. Data model
- `policies {platformId, version, categories[{name, allowBelow, blockAbove}], text}`
- `decisions {itemId, platformId, layer, decision, scores{}, category, rationale, policyVersion, modelVersion, ts}`: append-only
- `review_tasks {itemId, queue, status, assignee, slaDeadline, decision}`
- `appeals {decisionId, userReason, outcome}`

## 9. Scaling and reliability
- The gateway is stateless and horizontally scaled. L2 is called with batching.
- Async work uses a partitioned stream, and consumers autoscale on lag.
- **Fail-safe mode:** if L2 or L3 is down, the policy decides whether to fail open (allow + review later) or fail closed (hold). Usually closed for images and open for low-risk text.

## 10. Security and wellbeing
- Reviewer wellbeing: blur by default, grayscale, exposure limits per reviewer.
- PII minimization: the minimum context is sent to the LLM, and it is redacted where possible.
- Retention limits on stored content, while decisions are kept for audit.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Cascade | LLM on everything | 100× cheaper with lower latency. The LLM only sees the hard cases |
| Hide while reviewing | Block or allow immediately | Balances user experience and safety for uncertain items |
| Policy as data | Policy in code | Trust & Safety teams can iterate without engineers |

## Real-world use cases
- Social and community apps: comments, posts, DMs
- Marketplaces: scam listings and fake products
- Dating apps: harassment and explicit content
- Gaming chat and live-stream comments

## How to implement it for real
- Data: public toxicity datasets (e.g. the Jigsaw toxic comment dataset on Kaggle) plus your own forum app
- MVP: /moderate API with L1 rules → classifier → LLM judge, review queue UI, per-category thresholds
- Show it off: a cost and latency breakdown per layer, and a precision/recall table per category
