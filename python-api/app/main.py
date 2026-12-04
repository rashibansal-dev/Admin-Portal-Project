"""Endorsements Management System - FastAPI backend.

Run:  uvicorn app.main:app --reload --port 8000
"""
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from psycopg2.extras import Json

from .db import get_cursor
from .schemas import (
    ClaimCreate,
    ClaimUpdate,
    DocumentCreate,
    FolderCreate,
    EndorsementCreate,
    EndorsementUpdate,
    EntityCreate,
    EntityImport,
    EntityUpdate,
    LoginRequest,
    PolicyCreate,
    PolicyUpdate,
)
from .security import create_token, decode_token, verify_password

_ENTITY_TYPES = {"client", "insurer", "broker", "third_party"}

app = FastAPI(title="Endorsements Management System", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------- #
# Auth dependency
# --------------------------------------------------------------------- #
def current_user(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    payload = decode_token(authorization[7:])
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return payload


def require_approver(user=Depends(current_user)):
    if user.get("role") not in ("approver", "admin"):
        raise HTTPException(status_code=403, detail="Approver role required")
    return user


# --------------------------------------------------------------------- #
# Auth
# --------------------------------------------------------------------- #
@app.post("/api/auth/login")
def login(body: LoginRequest):
    with get_cursor() as cur:
        cur.execute(
            "SELECT id, username, full_name, role, password_hash, is_active "
            "FROM users WHERE username = %s",
            (body.username,),
        )
        user = cur.fetchone()
    if not user or not user["is_active"] or not verify_password(
        body.password, user["password_hash"]
    ):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_token(
        {"sub": user["id"], "username": user["username"], "role": user["role"]}
    )
    return {
        "token": token,
        "user": {
            "id": user["id"],
            "username": user["username"],
            "full_name": user["full_name"],
            "role": user["role"],
        },
    }


# --------------------------------------------------------------------- #
# Reference data
# --------------------------------------------------------------------- #
@app.get("/api/endorsement-types")
def endorsement_types(_=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT id, code, name, description FROM endorsement_types ORDER BY name")
        return cur.fetchall()


@app.get("/api/policies")
def list_policies(q: str = "", lob: str = "", _=Depends(current_user)):
    sql = (
        "SELECT id, policy_number, insured_name, line_of_business, product, insurer, "
        "inception_date, expiry_date, premium, currency, status FROM policies"
    )
    clauses, params = [], []
    if q:
        clauses.append("(policy_number ILIKE %s OR insured_name ILIKE %s)")
        params += [f"%{q}%", f"%{q}%"]
    if lob:
        clauses.append("line_of_business = %s")
        params.append(lob)
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY policy_number"
    with get_cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@app.get("/api/policies/portfolio")
def policy_portfolio(_=Depends(current_user)):
    """Aggregated portfolio view: totals plus breakdowns."""
    with get_cursor() as cur:
        cur.execute(
            "SELECT COUNT(*) AS n, COALESCE(SUM(premium),0) AS premium, "
            "COALESCE(AVG(premium),0) AS avg_premium, "
            "COUNT(*) FILTER (WHERE status='active') AS active FROM policies"
        )
        totals = cur.fetchone()
        cur.execute(
            "SELECT product, COUNT(*) AS n, COALESCE(SUM(premium),0) AS premium "
            "FROM policies GROUP BY product ORDER BY premium DESC"
        )
        by_product = cur.fetchall()
        cur.execute(
            "SELECT insurer, COUNT(*) AS n, COALESCE(SUM(premium),0) AS premium "
            "FROM policies GROUP BY insurer ORDER BY premium DESC"
        )
        by_insurer = cur.fetchall()
        cur.execute("SELECT status, COUNT(*) AS n FROM policies GROUP BY status ORDER BY status")
        by_status = cur.fetchall()
    return {
        "totals": totals,
        "by_product": by_product,
        "by_insurer": by_insurer,
        "by_status": by_status,
    }


@app.get("/api/policies/{policy_id}")
def get_policy(policy_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM policies WHERE id = %s", (policy_id,))
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Policy not found")
    return row


_POLICY_COLS = ("insured_name", "entity_id", "policy_ref", "account_code", "line_of_business",
                "product", "insurer", "policy_type", "issue_date", "date_of_supply",
                "inception_date", "expiry_date", "branch", "ex_gratia_fund", "is_reverse_flow",
                "reverse_party", "source_opportunity", "premium", "currency", "invoice_frequency",
                "insurer_invoice_no", "brokerage_tax_invoice", "installments_count",
                "end_invoice_frequency", "end_invoice_case", "end_refund_calc",
                "end_additional_clause", "status")
_LOB_CODES = {"motor", "corporate_risk", "people_solutions"}
_LOB_PREFIX = {"motor": "MO", "corporate_risk": "CR", "people_solutions": "PS"}


def _lob_of_policy(cur, policy_id) -> str:
    cur.execute("SELECT line_of_business FROM policies WHERE id = %s", (policy_id,))
    row = cur.fetchone()
    return row["line_of_business"] if row else "corporate_risk"


def _yy() -> str:
    return datetime.now().strftime("%y")


@app.post("/api/policies", status_code=201)
def create_policy(body: PolicyCreate, _=Depends(current_user)):
    with get_cursor(commit=True) as cur:
        number = (body.policy_number or "").strip()
        if not number:
            cur.execute("SELECT COUNT(*) AS n FROM policies")
            number = f"PO-{_yy()}-{cur.fetchone()['n'] + 1:05d}"
        cur.execute("SELECT 1 FROM policies WHERE policy_number = %s", (number,))
        if cur.fetchone():
            raise HTTPException(status_code=409, detail="policy_number already exists")
        lob = body.line_of_business if body.line_of_business in _LOB_CODES else "corporate_risk"
        cur.execute(
            """INSERT INTO policies
               (policy_number, insured_name, entity_id, line_of_business, product, insurer,
                inception_date, expiry_date, premium, currency, status)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
            (number, body.insured_name, body.entity_id, lob, body.product,
             body.insurer, body.inception_date, body.expiry_date, body.premium,
             body.currency, body.status),
        )
        return cur.fetchone()


@app.put("/api/policies/{policy_id}")
def update_policy(policy_id: int, body: PolicyUpdate, _=Depends(current_user)):
    fields, params = [], []
    for col in _POLICY_COLS:
        val = getattr(body, col)
        if val is not None:
            fields.append(f"{col} = %s")
            params.append(val)
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    params.append(policy_id)
    with get_cursor(commit=True) as cur:
        cur.execute(f"UPDATE policies SET {', '.join(fields)} WHERE id = %s RETURNING *", params)
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Policy not found")
    return row


# ---- Policy child resources: risks / members / installments ---------
_RISK_COLS = ("plan_name", "category", "subline_of_business", "number_of_lives", "sum_insured",
              "deductible", "coinsurance", "network", "taxable", "non_taxable", "vat_type",
              "vat_amount", "total_payable", "premium_remarks")
_MEMBER_COLS = ("employee_id", "first_name", "middle_name", "last_name", "relation",
                "date_of_birth", "gender", "marital_status", "nationality", "emirates_id",
                "category", "source", "status")
_INST_COLS = ("installment_no", "ppw_date", "due_date", "amount", "currency", "status")


def _child_list(table, policy_id, order="id"):
    with get_cursor() as cur:
        cur.execute(f"SELECT * FROM {table} WHERE policy_id = %s ORDER BY {order}", (policy_id,))
        return cur.fetchall()


def _child_insert(table, cols, policy_id, body: dict):
    use = [(c, body[c]) for c in cols if c in body and body[c] is not None]
    names = ["policy_id"] + [c for c, _ in use]
    ph = ", ".join(["%s"] * len(names))
    vals = [policy_id] + [v for _, v in use]
    with get_cursor(commit=True) as cur:
        cur.execute("SELECT 1 FROM policies WHERE id = %s", (policy_id,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail="Policy not found")
        cur.execute(f"INSERT INTO {table} ({', '.join(names)}) VALUES ({ph}) RETURNING *", vals)
        return cur.fetchone()


def _child_delete(table, policy_id, child_id):
    with get_cursor(commit=True) as cur:
        cur.execute(f"DELETE FROM {table} WHERE id = %s AND policy_id = %s", (child_id, policy_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": child_id}


@app.get("/api/policies/{policy_id}/risks")
def list_risks(policy_id: int, _=Depends(current_user)):
    return _child_list("policy_risks", policy_id)


@app.post("/api/policies/{policy_id}/risks", status_code=201)
def add_risk(policy_id: int, body: dict, _=Depends(current_user)):
    return _child_insert("policy_risks", _RISK_COLS, policy_id, body)


@app.delete("/api/policies/{policy_id}/risks/{risk_id}")
def del_risk(policy_id: int, risk_id: int, _=Depends(current_user)):
    return _child_delete("policy_risks", policy_id, risk_id)


@app.get("/api/policies/{policy_id}/members")
def list_members(policy_id: int, _=Depends(current_user)):
    return _child_list("policy_members", policy_id)


@app.post("/api/policies/{policy_id}/members", status_code=201)
def add_member(policy_id: int, body: dict, _=Depends(current_user)):
    return _child_insert("policy_members", _MEMBER_COLS, policy_id, body)


@app.delete("/api/policies/{policy_id}/members/{member_id}")
def del_member(policy_id: int, member_id: int, _=Depends(current_user)):
    return _child_delete("policy_members", policy_id, member_id)


@app.get("/api/policies/{policy_id}/installments")
def list_installments(policy_id: int, _=Depends(current_user)):
    return _child_list("policy_installments", policy_id, order="installment_no")


@app.post("/api/policies/{policy_id}/installments", status_code=201)
def add_installment(policy_id: int, body: dict, _=Depends(current_user)):
    return _child_insert("policy_installments", _INST_COLS, policy_id, body)


@app.delete("/api/policies/{policy_id}/installments/{inst_id}")
def del_installment(policy_id: int, inst_id: int, _=Depends(current_user)):
    return _child_delete("policy_installments", policy_id, inst_id)


# --------------------------------------------------------------------- #
# Entities
# --------------------------------------------------------------------- #
# columns settable on create/update (servicing_team handled separately as JSON)
_ENTITY_COLS = ("name", "entity_type", "registration_type", "source", "source_details",
                "street_address", "area_zone", "po_box", "city", "country", "phone",
                "contact_email", "trade_license_no", "trading_name", "trn_number",
                "industry_class", "industry_segment", "domain_name", "corporate_type",
                "number_of_lives", "is_group_entity", "parent_id", "status")


@app.get("/api/entities")
def list_entities(q: str = "", entity_type: str = "", _=Depends(current_user)):
    clauses, params = [], []
    if q:
        clauses.append("(entity_code ILIKE %s OR name ILIKE %s)")
        params += [f"%{q}%", f"%{q}%"]
    if entity_type:
        clauses.append("entity_type = %s")
        params.append(entity_type)
    sql = "SELECT * FROM entities"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY entity_code"
    with get_cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@app.get("/api/entities/{entity_id}")
def get_entity(entity_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM entities WHERE id = %s", (entity_id,))
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Entity not found")
    return row


def _next_entity_code(cur) -> str:
    cur.execute("SELECT COUNT(*) AS n FROM entities")
    return f"EI-{cur.fetchone()['n'] + 1:05d}"


@app.post("/api/entities", status_code=201)
def create_entity(body: EntityCreate, _=Depends(current_user)):
    if body.entity_type not in _ENTITY_TYPES:
        raise HTTPException(status_code=400, detail="Invalid entity_type")
    with get_cursor(commit=True) as cur:
        code = (body.entity_code or "").strip() or _next_entity_code(cur)
        cur.execute("SELECT 1 FROM entities WHERE entity_code = %s", (code,))
        if cur.fetchone():
            raise HTTPException(status_code=409, detail="entity_code already exists")
        team = Json(body.servicing_team) if body.servicing_team is not None else Json([])
        cur.execute(
            """INSERT INTO entities
               (entity_code, name, entity_type, registration_type, source, source_details,
                street_address, area_zone, po_box, city, country, phone, contact_email,
                trade_license_no, trading_name, trn_number, industry_class, industry_segment,
                domain_name, corporate_type, number_of_lives, is_group_entity, parent_id,
                servicing_team, status)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               RETURNING *""",
            (code, body.name, body.entity_type, body.registration_type, body.source,
             body.source_details, body.street_address, body.area_zone, body.po_box, body.city,
             body.country, body.phone, body.contact_email, body.trade_license_no,
             body.trading_name, body.trn_number, body.industry_class, body.industry_segment,
             body.domain_name, body.corporate_type, body.number_of_lives, body.is_group_entity,
             body.parent_id, team, body.status),
        )
        return cur.fetchone()


@app.put("/api/entities/{entity_id}")
def update_entity(entity_id: int, body: EntityUpdate, _=Depends(current_user)):
    fields, params = [], []
    for col in _ENTITY_COLS:
        val = getattr(body, col)
        if val is not None:
            fields.append(f"{col} = %s")
            params.append(val)
    if body.servicing_team is not None:
        fields.append("servicing_team = %s")
        params.append(Json(body.servicing_team))
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    params.append(entity_id)
    with get_cursor(commit=True) as cur:
        cur.execute(f"UPDATE entities SET {', '.join(fields)} WHERE id = %s RETURNING *", params)
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Entity not found")
    return row


@app.post("/api/entities/import")
def import_entities(body: EntityImport, _=Depends(current_user)):
    """Validate and bulk-insert entities. Rows with a duplicate or missing
    code/name are skipped and reported, the rest are committed."""
    created, skipped, errors = 0, 0, []
    with get_cursor(commit=True) as cur:
        for i, row in enumerate(body.entities, start=1):
            code = (row.entity_code or "").strip()
            name = (row.name or "").strip()
            if not code or not name:
                errors.append({"row": i, "reason": "Missing entity_code or name"})
                skipped += 1
                continue
            etype = row.entity_type if row.entity_type in _ENTITY_TYPES else "client"
            cur.execute("SELECT 1 FROM entities WHERE entity_code = %s", (code,))
            if cur.fetchone():
                errors.append({"row": i, "reason": f"Duplicate code {code}"})
                skipped += 1
                continue
            cur.execute(
                """INSERT INTO entities
                   (entity_code, name, entity_type, parent_id, contact_email,
                    phone, address, country, status)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (code, name, etype, row.parent_id, row.contact_email,
                 row.phone, row.address, row.country, row.status or "active"),
            )
            created += 1
    return {"created": created, "skipped": skipped, "errors": errors}


# --------------------------------------------------------------------- #
# Claims
# --------------------------------------------------------------------- #
_CLAIM_SELECT = """
    SELECT c.id, c.claim_number, c.policy_id, p.policy_number, p.insured_name,
           p.line_of_business, c.claim_type, c.date_of_loss, c.reported_date,
           c.description, c.amount_claimed, c.amount_approved, c.status,
           c.handler, c.created_at
    FROM claims c
    JOIN policies p ON p.id = c.policy_id
"""
_CLAIM_STATUSES = {"open", "under_review", "approved", "settled", "rejected"}
_CLAIM_COLS = ("claim_type", "date_of_loss", "reported_date", "description",
               "amount_claimed", "amount_approved", "status")


@app.get("/api/claims")
def list_claims(status: str = "", policy_id: int = 0, q: str = "", lob: str = "",
                _=Depends(current_user)):
    clauses, params = [], []
    if status:
        clauses.append("c.status = %s")
        params.append(status)
    if policy_id:
        clauses.append("c.policy_id = %s")
        params.append(policy_id)
    if lob:
        clauses.append("p.line_of_business = %s")
        params.append(lob)
    if q:
        clauses.append("(c.claim_number ILIKE %s OR p.insured_name ILIKE %s)")
        params += [f"%{q}%", f"%{q}%"]
    sql = _CLAIM_SELECT + (" WHERE " + " AND ".join(clauses) if clauses else "")
    sql += " ORDER BY c.id DESC"
    with get_cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@app.get("/api/claims/{claim_id}")
def get_claim(claim_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute(_CLAIM_SELECT + " WHERE c.id = %s", (claim_id,))
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Claim not found")
    return row


def _next_claim_number(cur, policy_id) -> str:
    pref = _LOB_PREFIX[_lob_of_policy(cur, policy_id)]
    cur.execute("SELECT COUNT(*) AS n FROM claims c JOIN policies p ON p.id=c.policy_id "
                "WHERE p.line_of_business = (SELECT line_of_business FROM policies WHERE id=%s)",
                (policy_id,))
    return f"CL{pref}-{_yy()}-{cur.fetchone()['n'] + 1:04d}"


@app.post("/api/claims", status_code=201)
def create_claim(body: ClaimCreate, user=Depends(current_user)):
    if body.status not in _CLAIM_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid status")
    with get_cursor(commit=True) as cur:
        number = _next_claim_number(cur, body.policy_id)
        cur.execute(
            """INSERT INTO claims
               (claim_number, policy_id, claim_type, date_of_loss, reported_date,
                description, amount_claimed, amount_approved, status, handler)
               VALUES (%s,%s,%s,%s,COALESCE(%s, CURRENT_DATE),%s,%s,%s,%s,%s) RETURNING id""",
            (number, body.policy_id, body.claim_type, body.date_of_loss, body.reported_date,
             body.description, body.amount_claimed, body.amount_approved, body.status, user["sub"]),
        )
        new_id = cur.fetchone()["id"]
    return get_claim(new_id, user)


@app.put("/api/claims/{claim_id}")
def update_claim(claim_id: int, body: ClaimUpdate, user=Depends(current_user)):
    fields, params = [], []
    for col in _CLAIM_COLS:
        val = getattr(body, col)
        if val is not None:
            fields.append(f"{col} = %s")
            params.append(val)
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    params.append(claim_id)
    with get_cursor(commit=True) as cur:
        cur.execute(f"UPDATE claims SET {', '.join(fields)} WHERE id = %s", params)
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Claim not found")
    return get_claim(claim_id, user)


# --------------------------------------------------------------------- #
# Lines of business
# --------------------------------------------------------------------- #
@app.get("/api/lob/{code}/summary")
def lob_summary(code: str, _=Depends(current_user)):
    if code not in _LOB_CODES:
        raise HTTPException(status_code=404, detail="Unknown line of business")
    with get_cursor() as cur:
        cur.execute(
            "SELECT COUNT(*) AS policies, COALESCE(SUM(premium),0) AS premium "
            "FROM policies WHERE line_of_business = %s",
            (code,),
        )
        pol = cur.fetchone()
        cur.execute(
            "SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE e.status='pending') AS pending "
            "FROM endorsements e JOIN policies p ON p.id = e.policy_id "
            "WHERE p.line_of_business = %s",
            (code,),
        )
        endo = cur.fetchone()
        cur.execute(
            "SELECT COUNT(*) AS n FROM claims c JOIN policies p ON p.id = c.policy_id "
            "WHERE p.line_of_business = %s",
            (code,),
        )
        claims = cur.fetchone()["n"]
    return {
        "code": code,
        "policies": pol["policies"],
        "premium": pol["premium"],
        "endorsements": endo["n"],
        "pending": endo["pending"],
        "claims": claims,
    }


# --------------------------------------------------------------------- #
# Dashboard
# --------------------------------------------------------------------- #
@app.get("/api/dashboard/stats")
def dashboard_stats(_=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT status, COUNT(*) AS n FROM endorsements GROUP BY status")
        by_status = {r["status"]: r["n"] for r in cur.fetchall()}
        cur.execute("SELECT COUNT(*) AS n FROM policies")
        policies = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n FROM endorsements")
        total = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n FROM entities")
        entities = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n FROM claims")
        claims = cur.fetchone()["n"]
    return {
        "total_endorsements": total,
        "total_policies": policies,
        "total_entities": entities,
        "total_claims": claims,
        "draft": by_status.get("draft", 0),
        "pending": by_status.get("pending", 0),
        "approved": by_status.get("approved", 0),
        "rejected": by_status.get("rejected", 0),
    }


# --------------------------------------------------------------------- #
# Endorsements
# --------------------------------------------------------------------- #
_END_SELECT = """
    SELECT e.id, e.endorsement_number, e.policy_id, p.policy_number, p.insured_name,
           p.line_of_business, p.product, e.type_id, t.name AS type_name, e.effective_date,
           e.description, e.premium_adjustment, e.reason, e.meta, e.status, e.created_by,
           e.approved_by, e.created_at, e.approved_at
    FROM endorsements e
    JOIN policies p ON p.id = e.policy_id
    JOIN endorsement_types t ON t.id = e.type_id
"""


@app.get("/api/endorsements")
def list_endorsements(status: str = "", policy_id: int = 0, q: str = "",
                      lob: str = "", _=Depends(current_user)):
    clauses, params = [], []
    if status:
        clauses.append("e.status = %s")
        params.append(status)
    if policy_id:
        clauses.append("e.policy_id = %s")
        params.append(policy_id)
    if lob:
        clauses.append("p.line_of_business = %s")
        params.append(lob)
    if q:
        clauses.append("(e.endorsement_number ILIKE %s OR p.insured_name ILIKE %s)")
        params += [f"%{q}%", f"%{q}%"]
    sql = _END_SELECT + (" WHERE " + " AND ".join(clauses) if clauses else "")
    sql += " ORDER BY e.id DESC"
    with get_cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@app.get("/api/endorsements/{end_id}")
def get_endorsement(end_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute(_END_SELECT + " WHERE e.id = %s", (end_id,))
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Endorsement not found")
    return row


def _next_number(cur, policy_id) -> str:
    pref = _LOB_PREFIX[_lob_of_policy(cur, policy_id)]
    cur.execute("SELECT COUNT(*) AS n FROM endorsements e JOIN policies p ON p.id=e.policy_id "
                "WHERE p.line_of_business = (SELECT line_of_business FROM policies WHERE id=%s)",
                (policy_id,))
    return f"EN{pref}-{_yy()}-{cur.fetchone()['n'] + 1:04d}"


@app.post("/api/endorsements", status_code=201)
def create_endorsement(body: EndorsementCreate, user=Depends(current_user)):
    with get_cursor(commit=True) as cur:
        number = _next_number(cur, body.policy_id)
        cur.execute(
            """INSERT INTO endorsements
               (endorsement_number, policy_id, type_id, effective_date,
                description, premium_adjustment, reason, meta, status, created_by)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (number, body.policy_id, body.type_id, body.effective_date,
             body.description, body.premium_adjustment, body.reason,
             Json(body.meta or {}), body.status, user["sub"]),
        )
        new_id = cur.fetchone()["id"]
    return get_endorsement(new_id, user)


@app.put("/api/endorsements/{end_id}")
def update_endorsement(end_id: int, body: EndorsementUpdate, user=Depends(current_user)):
    fields, params = [], []
    for col in ("type_id", "effective_date", "description", "premium_adjustment", "reason", "status"):
        val = getattr(body, col)
        if val is not None:
            fields.append(f"{col} = %s")
            params.append(val)
    if body.meta is not None:
        fields.append("meta = %s")
        params.append(Json(body.meta))
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    params.append(end_id)
    with get_cursor(commit=True) as cur:
        cur.execute(f"UPDATE endorsements SET {', '.join(fields)} WHERE id = %s", params)
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Endorsement not found")
    return get_endorsement(end_id, user)


# ---- Folders + Documents (Documents tab) ----------------------------
@app.get("/api/endorsements/{end_id}/folders")
def list_folders(end_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM endorsement_folders WHERE endorsement_id = %s ORDER BY id", (end_id,))
        return cur.fetchall()


@app.post("/api/endorsements/{end_id}/folders", status_code=201)
def add_folder(end_id: int, body: FolderCreate, _=Depends(current_user)):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="name is required")
    with get_cursor(commit=True) as cur:
        cur.execute("SELECT 1 FROM endorsements WHERE id = %s", (end_id,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail="Endorsement not found")
        cur.execute(
            "INSERT INTO endorsement_folders (endorsement_id, name) VALUES (%s,%s) RETURNING *",
            (end_id, body.name.strip()),
        )
        return cur.fetchone()


@app.delete("/api/endorsements/{end_id}/folders/{folder_id}")
def delete_folder(end_id: int, folder_id: int, _=Depends(current_user)):
    with get_cursor(commit=True) as cur:
        cur.execute("DELETE FROM endorsement_folders WHERE id = %s AND endorsement_id = %s", (folder_id, end_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Folder not found")
    return {"deleted": folder_id}


@app.get("/api/endorsements/{end_id}/documents")
def list_documents(end_id: int, _=Depends(current_user)):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM endorsement_documents WHERE endorsement_id = %s ORDER BY id", (end_id,))
        return cur.fetchall()


@app.post("/api/endorsements/{end_id}/documents", status_code=201)
def add_document(end_id: int, body: DocumentCreate, _=Depends(current_user)):
    if not body.file_name.strip():
        raise HTTPException(status_code=400, detail="file_name is required")
    with get_cursor(commit=True) as cur:
        cur.execute("SELECT 1 FROM endorsements WHERE id = %s", (end_id,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail="Endorsement not found")
        cur.execute(
            """INSERT INTO endorsement_documents
               (endorsement_id, folder_id, file_name, document_type, size_kb, expiry_date, uploaded_by, note)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
            (end_id, body.folder_id, body.file_name.strip(), body.document_type,
             body.size_kb, body.expiry_date or None, body.uploaded_by, body.note),
        )
        return cur.fetchone()


@app.delete("/api/endorsements/{end_id}/documents/{doc_id}")
def delete_document(end_id: int, doc_id: int, _=Depends(current_user)):
    with get_cursor(commit=True) as cur:
        cur.execute(
            "DELETE FROM endorsement_documents WHERE id = %s AND endorsement_id = %s",
            (doc_id, end_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Document not found")
    return {"deleted": doc_id}


def _set_decision(end_id: int, user, status: str):
    with get_cursor(commit=True) as cur:
        cur.execute(
            "UPDATE endorsements SET status=%s, approved_by=%s, approved_at=%s "
            "WHERE id=%s AND status='pending'",
            (status, user["sub"], datetime.now(timezone.utc), end_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(
                status_code=409,
                detail="Endorsement not found or not in 'pending' status",
            )
    return get_endorsement(end_id, user)


@app.post("/api/endorsements/{end_id}/approve")
def approve(end_id: int, user=Depends(require_approver)):
    return _set_decision(end_id, user, "approved")


@app.post("/api/endorsements/{end_id}/reject")
def reject(end_id: int, user=Depends(require_approver)):
    return _set_decision(end_id, user, "rejected")


@app.get("/api/health")
def health():
    return {"status": "ok"}
