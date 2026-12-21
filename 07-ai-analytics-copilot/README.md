<p align="center"><img src="../assets/banners/07.svg" alt="07 · AI Analytics Copilot" width="100%"></p>

# 07 · AI Analytics Copilot (Text-to-Query) — System Design

## 1. Problem
Business users ask questions in plain English, such as "revenue by region last quarter vs the one before". The system turns the question into a safe database query (a MongoDB aggregation or SQL), runs it against the company's data, and returns a table, a chart and a short explanation.

## 2. Requirements
**Functional**
- Connect data sources: MongoDB, Postgres, MySQL.
- Ask a question and get back the generated query, results, an auto-picked chart and a short narrative.
- Follow-up questions ("now only for India"), saved questions and dashboards.

**Non-functional**
- **Read-only, always.** No generated query may modify data or read tables the user isn't allowed to see.
- Answer in under 10 s (p95). Queries must not overload the production database.
- Accuracy is measurable against a benchmark of questions with known correct queries.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Tenants | 2k companies | |
| Questions/day | 200k | **~2.3 QPS avg, ~20 peak** |
| Schema size | ~300 tables/collections per tenant | Too large to put in one prompt, so the schema has to be **retrieved** |
| Result size | Capped at 10k rows | Results cached ~1 MB max |

**Takeaway:** the hard parts are giving the model the right schema context and isolating query execution, not throughput.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client] --> API[API Gateway]
  API --> QS[Question Service]
  QS --> SR[Schema Retriever]
  SR --> SI[(Schema Index: tables, columns,<br/>descriptions, sample values - vectors)]
  QS --> LLM[LLM: generate query]
  QS --> VAL[Query Validator<br/>parse AST, allowlist, cost check]
  VAL --> EX[Executor Pool<br/>read replica, timeout, row limit]
  EX --> DS[(Customer data sources<br/>read replicas)]
  EX --> RC[(Result Cache)]
  QS --> VIZ[Chart Picker + Narrator - LLM]
  QS --> DB[(MongoDB: questions, dashboards, feedback)]
  CRAWL[Schema Crawler - scheduled] --> DS
  CRAWL --> SI
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Schema crawler | Nightly introspection: tables, columns, types, foreign keys, sample distinct values. Admins add business descriptions ("`amt` = revenue in cents") |
| Schema retriever | Embeds the question and retrieves the top-k relevant tables and columns plus their join paths |
| Query generator (LLM) | Prompt = relevant schema + business glossary + few-shot examples of verified question→query pairs + conversation context |
| Validator | Parses the query into a syntax tree and rejects anything but SELECT or `aggregate` (no `$out`/`$merge`), checks tables against the user's permissions, adds `LIMIT`, runs `EXPLAIN` for a cost estimate |
| Executor | Runs on a **read replica** with a read-only DB user, a statement timeout and a row limit |
| Self-correction loop | On a DB error or empty result, the error goes back to the LLM. At most 2 repairs |
| Chart picker and narrator | Looks at the result's shape (time series → line chart, category + measure → bar chart) and writes a one-paragraph explanation |

## 6. Flow
<!-- archify:07-query-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/07-query-flow-dark.svg">
  <img src="../diagrams/svg/07-query-flow-light.svg" alt="Question to answer: Question → Retrieve schema → Generate query → Validate → Run on replica → Chart + narrative → Answer">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  User->>QS: "top 5 products by revenue this month"
  QS->>SR: retrieve schema context
  QS->>LLM: generate query
  QS->>VAL: validate + permissions + EXPLAIN
  alt invalid
    QS->>LLM: repair with error (max 2)
  end
  QS->>EX: run on replica (timeout 15s, limit 10k)
  EX-->>QS: rows
  QS->>LLM: chart type + narrative
  QS-->>User: SQL, table, chart, text
```

</details>
<!-- /archify:07-query-flow -->

## 7. Deep dives
**Safety in layers (never trust the generated query)**
1. A DB user with SELECT-only grants on allowed schemas.
2. Validation of the parsed query (not a regex): statement type, table allowlist, no system catalogs.
3. Row-level security is injected by the system, for example a forced `WHERE tenant_id = ?`, and never left to the LLM.
4. Resource limits: timeout, row limit, cost threshold from EXPLAIN, per-tenant concurrency.

**Accuracy**
- Verified examples: every 👍 answer becomes a few-shot example, retrieved by question similarity.
- A semantic layer for metrics: admins define "revenue", "active user" and so on once, and the LLM uses those definitions instead of re-deriving them.
- An offline benchmark of questions with known correct queries is run on every prompt or model change, comparing results.

## 8. Data model
- `datasources {tenantId, type, encryptedConnString, replicaHost}`
- `schema_items {datasourceId, table, column, type, description, embedding}`
- `metrics {tenantId, name, definitionSql}`
- `questions {userId, text, generatedQuery, status, rowsReturned, latencyMs, feedback}`
- `dashboards {tenantId, tiles[{questionId, chartType}]}`

## 9. Scaling and reliability
- Executor pool per data-source type, with per-tenant concurrency limits so one tenant can't take the pool.
- Result cache key = hash(query) + data freshness window (e.g. 5 minutes).
- If the LLM is down, saved questions and dashboards still work because they run stored queries.

## 10. Security
- Connection strings encrypted with a key management service. The executor runs in an isolated network that can only reach customer replicas.
- Audit log of every executed query and who asked it.
- Result data is never used for training and never sent to the LLM beyond a small sample for the narrative. PII columns can be masked.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Retrieve schema per question | Whole schema in the prompt | Large schemas don't fit, and more noise means worse queries |
| Validate the parsed query | Trust a read-only DB user alone | Defense in depth, and EXPLAIN catches expensive queries |
| Semantic metric layer | Pure LLM generation | Consistent definitions across users |

## Real-world use cases
- SME owners asking sales questions without SQL
- E-commerce sellers analysing orders, returns and ads
- Operations teams: delivery delays, inventory levels
- Internal BI teams reducing ad-hoc report requests

## How to implement it for real
- Data: MongoDB Atlas sample datasets (e.g. sample_analytics, sample_supplies) or the Northwind / Pagila sample databases
- MVP: question → validated read-only aggregation → table + chart + explanation; saved dashboards
- Show it off: a 30-question benchmark with execution accuracy, and a demo of a blocked write query
