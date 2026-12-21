<p align="center"><img src="../assets/banners/10.svg" alt="10 · Invoice &amp; Receipt Extractor" width="100%"></p>

# 10 · AI Invoice & Receipt Extractor (Document AI) — System Design

## 1. Problem
Small businesses and finance teams receive invoices and receipts as PDFs, photos and email attachments. The system pulls out vendor, date, line items, tax and total, checks them, sorts them into expense categories, and syncs them to accounting tools, with a person correcting uncertain fields.

## 2. Requirements
**Functional**
- Ingest documents from upload, a forwarding email address (`bills@yourco.app`) or a mobile photo.
- Extract fields and line items into structured JSON, plus an expense category.
- A review screen that highlights low-confidence fields over the original image.
- Export to accounting software (QuickBooks, Xero, Zoho) or CSV.

**Non-functional**
- Field-level accuracy of at least 95% on totals and dates. **Money values are never silently wrong.**
- Processed in under 20 s. Bursts at month-end, when batches of 10k documents arrive.
- Financial documents: encrypted, tenant-isolated, audited.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Docs/month | 3M, 40% at month-end week | **Peak ~10 docs/s** |
| Pages/doc | 1.5 | 4.5M pages/month through vision |
| Storage | 500 KB/doc | ~1.5 TB/month in object storage |
| Human review | 15% of docs need a correction | Correction speed matters |

## 4. High-level architecture
```mermaid
flowchart LR
  UP[Upload / Mobile] --> API[API]
  MAIL[Inbound Email Webhook] --> API
  API --> OBJ[(Object Storage)]
  API --> Q[(Queue - priority per plan)]
  Q --> PRE[Preprocess: PDF→images,<br/>deskew, split multi-doc]
  PRE --> EXT[Extractor: Claude vision<br/>→ JSON schema + per-field confidence]
  EXT --> VAL[Validator: math checks,<br/>date sanity, duplicate detection]
  VAL -->|pass| CAT[Categorizer: vendor memory → LLM fallback]
  VAL -->|fail / low conf| RV[(Review Queue)]
  CAT --> DB[(MongoDB: documents, extractions)]
  RV --> UI[Review UI] --> DB
  DB --> SYNC[Sync Workers] --> ACC[Accounting APIs]
  UI -->|corrections| MEM[(Vendor templates + corrections)]
  MEM --> EXT
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Ingestion | Upload, a unique inbound email address per tenant (parse attachments), mobile camera with crop |
| Preprocessing | PDFs with a text layer use the text directly (cheap). Scans become images, deskewed and compressed |
| Extractor | A vision LLM with a strict JSON schema: `{vendor, invoiceNo, date, currency, lineItems[], subtotal, tax, total, confidence{field}}` |
| Validator (plain code) | `sum(lineItems) ≈ subtotal`, `subtotal + tax ≈ total`, date not in the future, currency is valid, duplicate check on (vendor, invoiceNo, total) |
| Categorizer | Vendor memory first ("Uber → Travel"), with the LLM only for vendors it hasn't seen |
| Review UI | Side by side: document image with field boxes, editable form, keyboard-first fast correction |
| Sync workers | OAuth to accounting tools, idempotent pushes, retries |

## 6. Flow
<!-- archify:10-extraction-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/10-extraction-flow-dark.svg">
  <img src="../diagrams/svg/10-extraction-flow-light.svg" alt="Extraction flow: Upload invoice → Queued → Preprocess → Extract JSON → Validate → Ready">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  User->>API: upload invoice.pdf
  API->>Queue: job
  Worker->>Preprocess: text layer? else images
  Worker->>LLM: extract JSON (with vendor hints if known)
  Worker->>Validator: math + duplicates
  alt valid & confident
    Worker->>DB: status=ready, auto-categorize
    Worker->>Sync: push to accounting (if auto-sync on)
  else
    Worker->>ReviewQueue: needs_review (highlight fields)
  end
```

</details>
<!-- /archify:10-extraction-flow -->

## 7. Deep dives
- **Trust in code, not the model:** money fields must pass the arithmetic checks. The LLM's own confidence is only one signal, and the validator is what gates auto-approval.
- **Learning from corrections:** each correction updates the vendor profile (date format, tax layout) and is added to the next extraction prompt as a hint, so accuracy improves per tenant without fine-tuning.
- **Cost:** using the text layer (no vision) for digital PDFs cuts cost by about 5×. Hash deduplication skips repeated uploads.

## 8. Data model
- `documents {tenantId, source, fileKey, hash, status: queued|extracted|needs_review|approved|synced}`
- `extractions {documentId, fields{}, lineItems[], confidence{}, modelVersion, validated, errors[]}`
- `corrections {documentId, field, before, after, userId}`
- `vendors {tenantId, name, aliases[], defaultCategory, hints{}}`
- `sync_jobs {documentId, target, externalId, status}`

## 9. Scaling and reliability
- Priority queues let paid plans and real-time uploads go ahead of bulk imports. Workers autoscale on queue depth.
- Sync uses the outbox pattern: the DB write and the sync intent are saved together, and the worker delivers at least once with an idempotency key.
- If the vision LLM fails, retry, then fall back to the backup provider, then to manual entry.

## 10. Security
- Encryption at rest with a key per tenant. Short-lived signed image URLs in the review UI.
- Inbound email: verify SPF and DKIM, scan attachments, accept only PDF and image types.
- Full audit trail: who changed which amount, and when.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Vision LLM | Classic OCR + templates | Works on unseen layouts with no per-vendor setup |
| Code validation gate | Trust the LLM's confidence | LLM confidence is poorly calibrated. Arithmetic checks are exact |
| Human-in-the-loop | Fully automatic | Finance requires correctness. Review is how accuracy is earned |

## Real-world use cases
- Expense management and employee reimbursements
- CA and bookkeeping firms processing client invoices (GST fields)
- Accounts-payable automation for SMEs
- Personal finance apps scanning receipts

## How to implement it for real
- Data: public receipt datasets (e.g. SROIE) plus your own bills and generated sample invoices
- MVP: upload/email → vision extraction → arithmetic validation → review UI → CSV export
- Show it off: field-level accuracy on 100 documents, and auto-approve rate vs review rate
