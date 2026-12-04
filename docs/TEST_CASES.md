# Test Cases — Endorsements Management System

Manual/acceptance test cases per module. Run the stack (see `README.md`), log in as the role
noted. Seed logins share password `password123`: `admin`, `agarcia` (agent), `bchen` (approver).

Legend: **Pre** = precondition, **Steps**, **Expected**.

## A. Authentication
- **A1 Valid login** — Steps: login `admin` / `password123`. Expected: lands on Dashboard.
- **A2 Invalid password** — Steps: login `admin` / `wrong`. Expected: "Invalid credentials".
- **A3 Token required** — Steps: call `/api/entities` with no token. Expected: 401.
- **A4 Approver gate** — Pre: login `agarcia`. Steps: POST `/api/endorsements/{id}/approve`.
  Expected: 403 (approver/admin only).

## B. Dashboard
- **B1** — Dashboard shows "Executive Broking Overview" with two queues and counts matching
  the number of unprocessed endorsements/claims.
- **B2** — "+ New Entity" opens the entity wizard; "View All" opens the LOB list.

## C. Entities
- **C1 Wizard tabs** — New Entity → the three tabs (Entity / Corporate / Servicing Team) switch.
- **C2 Required** — Save with blank Entity Name → error, focus returns to Entity Details.
- **C3 Create** — Fill name + fields, toggle a Servicing-Team role, Save → appears in list with
  an auto `EI-#####` code.
- **C4 Filter** — Filter by type and search by code/name → list narrows.
- **C5 Import** — Load sample CSV → preview flags duplicates/missing; Import → valid rows added.

## D. Policies
- **D1 Portfolio columns** — Register shows Policy # · Insured Entity · Line of Business · Insurer ·
  Policy Period · Status.
- **D2 Filters** — All Lines / All Insurers / All Policies (status) + search filter the list live.
- **D3 Status pills** — statuses render as Draft/Pending/In Billing/Placed/Cancelled pills.
- **D4 Workspace tabs** — open a policy → Overview, Covered Risks (plan switch Gold/Silver with
  premium/VAT), Members, Payment & Installments, Endorsements, Claims all render.
- **D5 Add member** — Members → Add Member, required name/DOB/nationality → member appears.
- **D6 Create policy** — Add Policy with blank number → auto `PO-26-#####`; duplicate number → 409.

## E. Endorsements
- **E1 LOB list** — Endorsements → People Solutions shows ENPS-… rows with Type (sub + Financial)
  and a member chip.
- **E2 Issue form** — Issue Endorsement → rich form; Inception Date required; Create → detail view
  with an auto `ENxx-26-####` number and status Open.
- **E3 Detail tabs** — detail page shows Overview (all meta fields) + Linked Policy sidebar,
  Members, Documents (with folder + count).
- **E4 Documents** — Documents tab: New Folder adds a folder; Upload adds a typed document; search
  + type filter work; Remove Folder/Document work.
- **E5 Status menu** — ⋮ sets Open / Pending* / In Billing / Cancelled; pill updates.
- **E6 Place gate (financial)** — Pre: a Financial endorsement missing invoices. Steps: ⋮ → Place
  Endorsement. Expected: "Enter Invoices to Place Endorsement" modal; blank → error; filling both →
  status becomes Placed and invoices saved.
- **E7 Import from Email** — pick an email → Create Endorsement → a "Request" endorsement is created
  on the matched policy.

## F. Claims
- **F1 LOB list** — Claim Requests → a line shows CLxx-… rows with status pills.
- **F2 Create** — Register Claim Request with blank Date of Loss → error; valid → auto `CLxx-26-####`.
- **F3 Status** — edit a claim through open → under review → approved/settled/rejected.

## G. Cross-cutting
- **G1 Parity** — point the frontend at the Node API (`localStorage.apiBase`) then the Python API;
  all screens behave identically.
- **G2 Schema load** — `schema.sql` loads with no error and seeds users/entities/policies/
  endorsements/claims and their children.
- **G3 Responsive** — at ~900px, the multi-column form grids collapse to one/two columns.

## H. API smoke (curl)
```
TOKEN=$(curl -s -X POST localhost:8001/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"password123"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s localhost:8001/api/dashboard/stats -H "Authorization: Bearer $TOKEN"
curl -s "localhost:8001/api/endorsements?lob=people_solutions" -H "Authorization: Bearer $TOKEN"
```
Expected: JSON with counts, and the ENPS endorsements.
