<p align="center"><img src="../assets/banners/21.svg" alt="21 · Real-time Fraud &amp; Risk Platform" width="100%"></p>

# 21 · Real-time Fraud & Risk Platform with AI Investigator — Senior System Design

> **Senior tier.** A payments company needs to score every transaction for fraud **in under 50 ms** before it's approved. Suspicious cases go to analysts, who get an **LLM investigator copilot** that gathers evidence and drafts the case write-up. Money, latency, correctness and regulation all at once.

## 1. Context
- 5k transactions/s average, 30k/s peak (sales events).
- Fraud patterns shift weekly. Fraudsters adapt to the rules.
- False positives cost revenue and customers. False negatives cost chargebacks.
- Regulators require explainable decisions and audit trails.

## 2. Requirements and SLOs
**Functional:** real-time scoring (approve / decline / step-up such as 3DS or OTP / review), a rules engine analysts can edit, machine-learning models, case management, LLM investigator copilot, feedback from chargebacks.

| SLO | Target |
|---|---|
| Scoring latency | **p99 ≤ 50 ms** (it sits inside the payment authorization path) |
| Availability | 99.99%. **If scoring fails, apply a safe default policy** and never block all payments |
| Feature freshness | Velocity features (transactions per card in the last 10 min) accurate within 1 s |
| Rule deploy time | Analyst edit to live ≤ 5 min, with a shadow test |

## 3. Scale and cost model
| Metric | Estimate |
|---|---|
| Peak TPS | 30k scoring requests/s |
| Features per request | ~300 (card, device, merchant, user, graph) |
| Feature store reads | 30k × ~10 keys = **300k reads/s** at < 5 ms |
| Events | ~10B/month into the stream for features and training |
| LLM use | **Only offline / in review** (~20k cases/day), never in the 50 ms path |

## 4. Architecture
```mermaid
flowchart LR
  PAY[Payment Auth Service] -->|sync, 50ms budget| SC[Scoring Service]
  SC --> FS[(Online Feature Store<br/>Redis/Aerospike)]
  SC --> RE[Rules Engine - in-memory]
  SC --> ML[Model Server - GBDT, in-process]
  SC --> DEC[Decision: approve / step-up /<br/>decline / review]
  DEC --> PAY
  PAY -->|events| K[(Kafka)]
  K --> SP[Stream Processor - Flink<br/>windowed velocity features]
  SP --> FS
  K --> DL[(Data Lake)]
  DL --> TR[Training Pipeline] --> REG[Model Registry] -->|canary| ML
  DEC -->|review| CM[Case Management]
  CM --> INV[LLM Investigator Copilot<br/>tools: txn history, graph, device, notes]
  CB[Chargeback feed] --> K
  CB --> LBL[(Labels)] --> TR
```

## 5. Key components
| Component | Senior-level concern |
|---|---|
| Scoring service | A strict time budget: features 10 ms, rules 5 ms, model 10 ms, rest headroom. **Partial features are allowed**, so a missing feature gets a default value instead of a timeout |
| Stream processor | Sliding-window aggregates (count/amount per card, device or IP over 1 min, 1 h, 24 h), exactly-once into the feature store |
| Rules engine | An analyst DSL compiled to an in-memory evaluator, versioned. New rules run in **shadow mode** first (log, don't act) |
| Model server | Gradient-boosted trees (fast, explainable with SHAP values) loaded in-process. Canary deploys with champion/challenger |
| Graph signals | Card ↔ device ↔ email ↔ IP links computed offline, with "fraud ring" scores pushed to the feature store |
| LLM investigator | For analyst cases only: gathers linked transactions and graph neighbors, summarizes evidence, drafts the SAR/case note, suggests a decision. **The analyst decides** |

## 6. Critical flow: authorization
<!-- archify:21-authorization-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/21-authorization-flow-dark.svg">
  <img src="../diagrams/svg/21-authorization-flow-light.svg" alt="Authorization scoring: Score request → Features ∥ rules → Model predict → Combine → Decision → Decision event → Update velocity">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Payment->>Scoring: score(txn) [deadline 50ms]
  par
    Scoring->>FeatureStore: card/device/merchant features (≤10ms)
  and
    Scoring->>Rules: hard rules (blocklists)
  end
  Scoring->>Model: predict(features) (≤10ms)
  Scoring->>Scoring: combine: rules override, score bands → decision
  Scoring-->>Payment: decision + reason codes
  Payment->>Kafka: txn + decision event
  Kafka->>Flink: update velocity windows (≤1s)
```

</details>
<!-- /archify:21-authorization-flow -->

## 7. Deep dives
1. **Training/serving skew.** Offline features (computed in batch) must exactly match online ones (streaming). Define each feature once in a feature platform that generates both the streaming job and the backfill, and run continuous skew monitoring.
2. **Label delay.** Chargebacks arrive 30–90 days later, so recent data is unlabeled. Use delayed-label training windows plus proxy labels (analyst decisions, customer disputes).
3. **Feedback loop bias.** Declined transactions never show whether they were fraud. Keep a small random exploration holdout (approve some low-risk-score declines within limits) to get unbiased data.
4. **Fail-safe behavior.** If scoring times out, the payment service applies a static fallback policy (approve under $X from known cards, step-up otherwise). That policy is designed and tested in advance, never improvised.
5. **The LLM's place.** It is kept out of the real-time path (latency, non-determinism, explainability). It adds value in investigation: compressing an hour of analyst digging into minutes.

## 8. Data and consistency
| Data | Store | Notes |
|---|---|---|
| Online features | Redis/Aerospike | Low latency, eventually consistent (≤ 1 s) |
| Decisions + reasons | Kafka → immutable audit store | Regulatory retention for years |
| Rules, models | Versioned registry | Every decision records the rule and model version |
| Cases | Postgres | Strong. Workflow states and assignments |

## 9. Failure modes
| Failure | Mitigation |
|---|---|
| Feature store slow | Per-call timeout, default values, degrade to rules only |
| Bad model deploy (decline spike) | Canary at 1%, automatic rollback on decline-rate or approval-rate anomaly |
| Bad rule (blocks a whole merchant category) | Shadow mode first, blast-radius limits, instant kill switch |
| Kafka lag means stale velocity | Lag alarms. Rules tighten automatically when features are stale |
| Region failure | Active-active scoring in multiple regions. Features replicated asynchronously, accepting a short staleness window |

## 10. Security and compliance
- PCI DSS: raw card numbers never reach scoring, only tokens.
- Explainability: reason codes per decision (from rules and the top SHAP features) for adverse-action notices.
- The LLM copilot sees tokenized PII. Outputs are reviewed, and analyst actions are audited.

## 11. Evolution path
- **v1:** rules engine + batch features + a simple model, async review queue.
- **v2:** streaming features, real-time model, shadow rules, case management.
- **v3:** graph/fraud-ring detection, LLM investigator, multi-region active-active, exploration holdout.

## 12. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| GBDT in the hot path | LLM or deep model | 50 ms, explainability, cheap inference |
| LLM only in investigation | LLM scoring | Latency and auditability. The LLM is best at summarizing evidence |
| Shadow mode for rules and models | Direct deploy | One bad rule can block millions in revenue in minutes |

## Real-world use cases
- Payment gateways and UPI apps
- E-commerce COD and refund abuse
- Digital lending and loan app fraud
- Promo and referral abuse in consumer apps

## How to implement it for real
- Data: public fraud datasets (e.g. the Kaggle credit card fraud dataset or IEEE-CIS fraud detection), replayed as a stream through Kafka or Redpanda
- MVP: scoring API with Redis velocity features, rules + gradient-boosted model, case queue with an LLM investigator summary
- Show it off: p99 scoring latency under load, and precision/recall at your chosen threshold

## 13. Questions a senior interviewer will ask
- How do you compute "transactions by this card in the last 10 minutes" accurately at 30k TPS?
- How do you evaluate a new model when labels arrive 60 days late?
- What is your fallback when the whole scoring service is down?
