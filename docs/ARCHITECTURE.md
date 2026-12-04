# Endorsements Management System — Architecture & Technical Design

An original rebuild (Python + Node.js + PostgreSQL) of an insurance broking platform,
reconstructed **from screenshots** of the reference application. It reproduces the business
functionality, workflows, fields, validations and screen structure — with its **own code,
styling and brand** (no third-party logo or product name).

---

## 1. Technology stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Database | PostgreSQL 13+ | Single schema, `schema.sql` creates tables + seed data |
| Backend A | Python / FastAPI | `python-api/`, port 8000 |
| Backend B | Node.js / Express | `node-api/`, port 8001 — **functionally identical** to the Python API |
| Frontend | Static HTML + CSS + vanilla JS | `frontend/`, talks to either API via `API_BASE` |
| Auth | PBKDF2-HMAC-SHA256 passwords + HMAC-signed bearer tokens (stdlib only) | identical format in both backends |

Either backend can serve the same frontend and the same database. Passwords and tokens use
the same algorithm on both sides.

## 2. Modules, pages & navigation

Sidebar (nested, matching the reference):

- **Dashboard** — "Executive Broking Overview": two queues (Unprocessed Endorsements,
  Unprocessed Claim Requests) + New Entity.
- **Entities List** — list/search/filter; `entity-form` is a 3-tab registration wizard
  (Entity Details / Corporate Details / Servicing Team) with a role matrix; CSV import.
- **Policies Portfolio** — filterable register (Policy # · Insured Entity · Line of Business ·
  Insurer · Policy Period · Status); `policy-view` is a 6-tab workspace
  (Overview / Covered Risks / Members / Payment & Installments / Endorsements / Claims);
  `policy-form` edits all fields incl. endorsement logic.
- **Endorsements** → People Solutions / Corporate Risks / Motor — per-LOB list; detail view
  (Overview / Members / Documents-with-folders); rich Issue-Endorsement form; Import-from-Email.
- **Claim Requests** → People Solutions / Corporate Risks / Motor — per-LOB list; create/edit.

Page files are listed in the top-level `README.md`.

## 3. Data model (entities & relationships)

```
users (id, username, email, password_hash, full_name, role[admin|agent|approver], is_active)

entities (id, entity_code 'EI-#####', name, entity_type, registration_type,
          source, street_address, area_zone, po_box, city, country, phone, contact_email,
          trade_license_no, trading_name, trn_number, industry_class, industry_segment,
          domain_name, corporate_type, number_of_lives, is_group_entity,
          parent_id → entities.id, servicing_team JSONB, status)

policies (id, policy_number 'PO-YY-#####', policy_ref, insured_name, entity_id → entities.id,
          account_code, line_of_business[motor|corporate_risk|people_solutions], product,
          insurer, policy_type, issue_date, date_of_supply, inception_date, expiry_date,
          branch, ex_gratia_fund, is_reverse_flow, reverse_party, source_opportunity,
          premium, currency, invoice_frequency, insurer_invoice_no, brokerage_tax_invoice,
          installments_count, end_invoice_frequency, end_invoice_case, end_refund_calc,
          end_additional_clause, status[draft|pending|in_billing|placed|cancelled])
  policy_risks      (id, policy_id, plan_name, category, subline_of_business, number_of_lives,
                     sum_insured, deductible, coinsurance, network, taxable, non_taxable,
                     vat_type, vat_amount, total_payable, premium_remarks)
  policy_members    (id, policy_id, employee_id, first/middle/last_name, relation, date_of_birth,
                     gender, marital_status, nationality, emirates_id, category, source, status)
  policy_installments (id, policy_id, installment_no, ppw_date, due_date, amount, currency, status)

endorsement_types (id, code, name, description)
endorsements (id, endorsement_number 'EN{CR|PS|MO}-YY-####', policy_id → policies.id, type_id,
              effective_date, description, premium_adjustment, reason, meta JSONB,
              status[draft|pending|request|open|pending_client|pending_insurer|pending_broker|
                     in_billing|placed|cancelled|approved|rejected], created_by, approved_by)
  endorsement_folders   (id, endorsement_id, name)
  endorsement_documents (id, endorsement_id, folder_id → endorsement_folders.id, file_name,
                         document_type, size_kb, expiry_date, uploaded_by, note, uploaded_at)

claims (id, claim_number 'CL{CR|PS|MO}-YY-####', policy_id → policies.id, claim_type,
        date_of_loss, reported_date, description, amount_claimed, amount_approved,
        status[open|under_review|approved|settled|rejected], handler)
```

The rich Issue-Endorsement fields (sub type, endorsement class, insurer dates, brokerage,
invoices, premium/VAT/payable, summary) are stored in the endorsements `meta` JSONB column.

## 4. API reference (same paths on both backends)

```
POST   /api/auth/login
GET    /api/entities?q=&entity_type=   GET/POST/PUT /api/entities[/{id}]   POST /api/entities/import
GET    /api/policies?q=&lob=           GET/POST/PUT /api/policies[/{id}]
GET    /api/policies/portfolio
GET/POST/DELETE /api/policies/{id}/risks|members|installments[/{cid}]
GET    /api/endorsement-types
GET    /api/endorsements?status=&policy_id=&q=&lob=   GET/POST/PUT /api/endorsements[/{id}]
POST   /api/endorsements/{id}/approve | /reject
GET/POST/DELETE /api/endorsements/{id}/folders[/{fid}]
GET/POST/DELETE /api/endorsements/{id}/documents[/{did}]
GET    /api/claims?status=&policy_id=&q=&lob=         GET/POST/PUT /api/claims[/{id}]
GET    /api/lob/{code}/summary
GET    /api/dashboard/stats            GET /api/health
```
All routes except `/api/auth/login` and `/api/health` require `Authorization: Bearer <token>`.

## 5. Key workflows, validations & calculations

- **Auth / roles** — approver/admin may approve/reject endorsements; enforced server-side.
- **ID generation** — policy `PO-YY-#####` (global sequence); endorsement/claim numbers carry
  the policy's line-of-business prefix (`CR`/`PS`/`MO`) with a per-line sequence; entity `EI-#####`.
- **Endorsement lifecycle** — Request → Open → Pending (Client/Insurer/Broker) → In Billing →
  Placed → Cancelled (set from the detail ⋮ menu).
- **Place gate** — a **Financial** endorsement cannot be Placed until both Insurer Invoice No and
  Brokerage Tax Invoice are present (modal enforces it).
- **Policy lifecycle** — Draft → Pending → In Billing → Placed → Cancelled.
- **Premium** — covered-risk plans carry Taxable, VAT Type/Amount, Total Payable; policy totals
  are summed from plans; endorsement VAT/brokerage are entered on the Issue form.
- **Required fields** — entity name; policy insured/product/insurer/dates; endorsement inception
  date; claim date of loss. Duplicate policy_number / entity_code are rejected (409).

## 6. UI / design

Light enterprise theme (`frontend/css/style.css`): white sidebar with a light-blue active state,
navy headings and buttons, Source Sans font, topbar with a product mark + "Digital Platform"
tagline, bell and user chip. Coloured status pills with icons (🕐 Pending, ✔ Placed, $ In Billing,
✕ Cancelled). Responsive grids collapse on narrow screens.

## 7. Assumptions (where the backend was not observable)

Because the reference backend and auth-only screens were not accessed, the following were
**inferred from screenshots** and are the main places to confirm:

1. Exact **status value lists** for policies and endorsements (inferred from the pills shown).
2. **ID formats** (`PO/EN../CL../EI/OP`) — pattern inferred from visible IDs.
3. Field-level **validation rules** and server-side **calculations** (VAT %, brokerage amount)
   are reasonable defaults, not confirmed formulas.
4. Members/census import file format and the "gated" required-fields rule are approximated.
5. Branding (logo, product name) is intentionally **original**, not the reference brand.
6. All data is **synthetic** seed data.

## 8. Build order (module by module)

Auth → Entities → Policies (+ workspace) → Endorsements (+ workflow, documents) → Claims →
Dashboard/nav/IDs → theme. Claims detail/rich-register and census import are the remaining items.
