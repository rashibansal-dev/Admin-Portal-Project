'use strict';
// Endorsements Management System - Express backend.
// Run:  node server.js     (listens on PORT, default 8001)
const express = require('express');
const cors = require('cors');
const db = require('./db');
const { verifyPassword, createToken, decodeToken } = require('./security');

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

// ------------------------------------------------------------------- //
// Auth middleware
// ------------------------------------------------------------------- //
function currentUser(req, res, next) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) {
    return res.status(401).json({ detail: 'Missing bearer token' });
  }
  const payload = decodeToken(auth.slice(7));
  if (!payload) return res.status(401).json({ detail: 'Invalid or expired token' });
  req.user = payload;
  next();
}

function requireApprover(req, res, next) {
  if (!['approver', 'admin'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Approver role required' });
  }
  next();
}

// small async wrapper so thrown errors become 500s
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(500).json({ detail: 'Internal server error' });
  });

// ------------------------------------------------------------------- //
// Auth
// ------------------------------------------------------------------- //
app.post('/api/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  const { rows } = await db.query(
    'SELECT id, username, full_name, role, password_hash, is_active FROM users WHERE username = $1',
    [username]
  );
  const user = rows[0];
  if (!user || !user.is_active || !verifyPassword(password || '', user.password_hash)) {
    return res.status(401).json({ detail: 'Invalid credentials' });
  }
  const token = createToken({ sub: user.id, username: user.username, role: user.role });
  res.json({
    token,
    user: {
      id: user.id, username: user.username,
      full_name: user.full_name, role: user.role,
    },
  });
}));

// ------------------------------------------------------------------- //
// Reference data
// ------------------------------------------------------------------- //
app.get('/api/endorsement-types', currentUser, wrap(async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, code, name, description FROM endorsement_types ORDER BY name'
  );
  res.json(rows);
}));

app.get('/api/policies', currentUser, wrap(async (req, res) => {
  const { q, lob } = req.query;
  let sql =
    'SELECT id, policy_number, insured_name, line_of_business, product, insurer, inception_date, ' +
    'expiry_date, premium, currency, status FROM policies';
  const clauses = [];
  const params = [];
  if (q) { params.push(`%${q}%`); clauses.push(`(policy_number ILIKE $${params.length} OR insured_name ILIKE $${params.length})`); }
  if (lob) { params.push(lob); clauses.push(`line_of_business = $${params.length}`); }
  if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ');
  sql += ' ORDER BY policy_number';
  const { rows } = await db.query(sql, params);
  res.json(rows);
}));

app.get('/api/policies/portfolio', currentUser, wrap(async (_req, res) => {
  const totals = await db.query(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(premium),0)::float AS premium,
            COALESCE(AVG(premium),0)::float AS avg_premium,
            COUNT(*) FILTER (WHERE status='active')::int AS active FROM policies`
  );
  const byProduct = await db.query(
    `SELECT product, COUNT(*)::int AS n, COALESCE(SUM(premium),0)::float AS premium
       FROM policies GROUP BY product ORDER BY premium DESC`
  );
  const byInsurer = await db.query(
    `SELECT insurer, COUNT(*)::int AS n, COALESCE(SUM(premium),0)::float AS premium
       FROM policies GROUP BY insurer ORDER BY premium DESC`
  );
  const byStatus = await db.query(
    `SELECT status, COUNT(*)::int AS n FROM policies GROUP BY status ORDER BY status`
  );
  res.json({
    totals: totals.rows[0],
    by_product: byProduct.rows,
    by_insurer: byInsurer.rows,
    by_status: byStatus.rows,
  });
}));

app.get('/api/policies/:id', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM policies WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ detail: 'Policy not found' });
  res.json(rows[0]);
}));

const POLICY_COLS = ['insured_name', 'entity_id', 'policy_ref', 'account_code', 'line_of_business',
  'product', 'insurer', 'policy_type', 'issue_date', 'date_of_supply', 'inception_date',
  'expiry_date', 'branch', 'ex_gratia_fund', 'is_reverse_flow', 'reverse_party',
  'source_opportunity', 'premium', 'currency', 'invoice_frequency', 'insurer_invoice_no',
  'brokerage_tax_invoice', 'installments_count', 'end_invoice_frequency', 'end_invoice_case',
  'end_refund_calc', 'end_additional_clause', 'status'];
const LOB_CODES = new Set(['motor', 'corporate_risk', 'people_solutions']);
const LOB_PREFIX = { motor: 'MO', corporate_risk: 'CR', people_solutions: 'PS' };
const yy = () => String(new Date().getFullYear()).slice(-2);
async function lobOfPolicy(policyId) {
  const { rows } = await db.query('SELECT line_of_business FROM policies WHERE id = $1', [policyId]);
  return rows[0] ? rows[0].line_of_business : 'corporate_risk';
}
const RISK_COLS = ['plan_name', 'category', 'subline_of_business', 'number_of_lives', 'sum_insured',
  'deductible', 'coinsurance', 'network', 'taxable', 'non_taxable', 'vat_type', 'vat_amount',
  'total_payable', 'premium_remarks'];
const MEMBER_COLS = ['employee_id', 'first_name', 'middle_name', 'last_name', 'relation',
  'date_of_birth', 'gender', 'marital_status', 'nationality', 'emirates_id', 'category', 'source', 'status'];
const INST_COLS = ['installment_no', 'ppw_date', 'due_date', 'amount', 'currency', 'status'];

app.post('/api/policies', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.insured_name || !b.product || !b.insurer || !b.inception_date || !b.expiry_date) {
    return res.status(400).json({ detail: 'insured_name, product, insurer and dates are required' });
  }
  let number = (b.policy_number || '').trim();
  if (!number) {
    const c = await db.query('SELECT COUNT(*)::int AS n FROM policies');
    number = `PO-${yy()}-${String(c.rows[0].n + 1).padStart(5, '0')}`;
  }
  const dup = await db.query('SELECT 1 FROM policies WHERE policy_number = $1', [number]);
  if (dup.rows[0]) return res.status(409).json({ detail: 'policy_number already exists' });
  const lob = LOB_CODES.has(b.line_of_business) ? b.line_of_business : 'corporate_risk';
  const { rows } = await db.query(
    `INSERT INTO policies
       (policy_number, insured_name, entity_id, line_of_business, product, insurer,
        inception_date, expiry_date, premium, currency, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [number, b.insured_name, b.entity_id || null, lob, b.product, b.insurer,
     b.inception_date, b.expiry_date, b.premium || 0, b.currency || 'AED', b.status || 'active']
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/policies/:id', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  POLICY_COLS.forEach((c) => {
    if (b[c] !== undefined && b[c] !== null) { params.push(b[c]); sets.push(`${c} = $${params.length}`); }
  });
  if (!sets.length) return res.status(400).json({ detail: 'No fields to update' });
  params.push(req.params.id);
  const { rows } = await db.query(
    `UPDATE policies SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params
  );
  if (!rows[0]) return res.status(404).json({ detail: 'Policy not found' });
  res.json(rows[0]);
}));

// ---- Policy child resources: risks / members / installments -------
function childRoutes(resource, table, cols, order) {
  app.get(`/api/policies/:id/${resource}`, currentUser, wrap(async (req, res) => {
    const { rows } = await db.query(`SELECT * FROM ${table} WHERE policy_id = $1 ORDER BY ${order}`, [req.params.id]);
    res.json(rows);
  }));
  app.post(`/api/policies/:id/${resource}`, currentUser, wrap(async (req, res) => {
    const b = req.body || {};
    const pol = await db.query('SELECT 1 FROM policies WHERE id = $1', [req.params.id]);
    if (!pol.rows[0]) return res.status(404).json({ detail: 'Policy not found' });
    const names = ['policy_id'];
    const vals = [req.params.id];
    cols.forEach((c) => { if (b[c] !== undefined && b[c] !== null) { names.push(c); vals.push(b[c]); } });
    const ph = names.map((_, i) => `$${i + 1}`).join(', ');
    const { rows } = await db.query(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${ph}) RETURNING *`, vals);
    res.status(201).json(rows[0]);
  }));
  app.delete(`/api/policies/:id/${resource}/:childId`, currentUser, wrap(async (req, res) => {
    const r = await db.query(`DELETE FROM ${table} WHERE id = $1 AND policy_id = $2`, [req.params.childId, req.params.id]);
    if (r.rowCount === 0) return res.status(404).json({ detail: 'Not found' });
    res.json({ deleted: Number(req.params.childId) });
  }));
}
childRoutes('risks', 'policy_risks', RISK_COLS, 'id');
childRoutes('members', 'policy_members', MEMBER_COLS, 'id');
childRoutes('installments', 'policy_installments', INST_COLS, 'installment_no');

// ------------------------------------------------------------------- //
// Entities
// ------------------------------------------------------------------- //
const ENTITY_TYPES = new Set(['client', 'insurer', 'broker', 'third_party']);
const ENTITY_COLS = ['name', 'entity_type', 'registration_type', 'source', 'source_details',
  'street_address', 'area_zone', 'po_box', 'city', 'country', 'phone', 'contact_email',
  'trade_license_no', 'trading_name', 'trn_number', 'industry_class', 'industry_segment',
  'domain_name', 'corporate_type', 'number_of_lives', 'is_group_entity', 'parent_id', 'status'];

app.get('/api/entities', currentUser, wrap(async (req, res) => {
  const { q, entity_type } = req.query;
  const clauses = [];
  const params = [];
  if (q) {
    params.push(`%${q}%`);
    clauses.push(`(entity_code ILIKE $${params.length} OR name ILIKE $${params.length})`);
  }
  if (entity_type) { params.push(entity_type); clauses.push(`entity_type = $${params.length}`); }
  let sql = 'SELECT * FROM entities';
  if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ');
  sql += ' ORDER BY entity_code';
  const { rows } = await db.query(sql, params);
  res.json(rows);
}));

app.get('/api/entities/:id', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM entities WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ detail: 'Entity not found' });
  res.json(rows[0]);
}));

async function nextEntityCode() {
  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM entities');
  return `EI-${String(rows[0].n + 1).padStart(5, '0')}`;
}

app.post('/api/entities', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ detail: 'name is required' });
  const code = (b.entity_code || '').trim() || await nextEntityCode();
  const type = ENTITY_TYPES.has(b.entity_type) ? b.entity_type : 'client';
  const dup = await db.query('SELECT 1 FROM entities WHERE entity_code = $1', [code]);
  if (dup.rows[0]) return res.status(409).json({ detail: 'entity_code already exists' });
  const { rows } = await db.query(
    `INSERT INTO entities
       (entity_code, name, entity_type, registration_type, source, source_details,
        street_address, area_zone, po_box, city, country, phone, contact_email,
        trade_license_no, trading_name, trn_number, industry_class, industry_segment,
        domain_name, corporate_type, number_of_lives, is_group_entity, parent_id,
        servicing_team, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25)
     RETURNING *`,
    [code, b.name, type, b.registration_type || 'Corporate', b.source || '', b.source_details || '',
     b.street_address || '', b.area_zone || '', b.po_box || '', b.city || '', b.country || '',
     b.phone || '', b.contact_email || '', b.trade_license_no || '', b.trading_name || '',
     b.trn_number || '', b.industry_class || '', b.industry_segment || '', b.domain_name || '',
     b.corporate_type || '', b.number_of_lives || null, b.is_group_entity || false,
     b.parent_id || null, JSON.stringify(b.servicing_team || []), b.status || 'active']
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/entities/:id', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  ENTITY_COLS.forEach((c) => {
    if (b[c] !== undefined && b[c] !== null) { params.push(b[c]); sets.push(`${c} = $${params.length}`); }
  });
  if (b.servicing_team !== undefined && b.servicing_team !== null) {
    params.push(JSON.stringify(b.servicing_team));
    sets.push(`servicing_team = $${params.length}::jsonb`);
  }
  if (!sets.length) return res.status(400).json({ detail: 'No fields to update' });
  params.push(req.params.id);
  const { rows } = await db.query(
    `UPDATE entities SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params
  );
  if (!rows[0]) return res.status(404).json({ detail: 'Entity not found' });
  res.json(rows[0]);
}));

app.post('/api/entities/import', currentUser, wrap(async (req, res) => {
  const list = (req.body && req.body.entities) || [];
  let created = 0, skipped = 0;
  const errors = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i] || {};
    const code = (r.entity_code || '').trim();
    const name = (r.name || '').trim();
    if (!code || !name) { errors.push({ row: i + 1, reason: 'Missing entity_code or name' }); skipped++; continue; }
    const type = ENTITY_TYPES.has(r.entity_type) ? r.entity_type : 'client';
    const dup = await db.query('SELECT 1 FROM entities WHERE entity_code = $1', [code]);
    if (dup.rows[0]) { errors.push({ row: i + 1, reason: `Duplicate code ${code}` }); skipped++; continue; }
    await db.query(
      `INSERT INTO entities
         (entity_code, name, entity_type, parent_id, contact_email, phone, address, country, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [code, name, type, r.parent_id || null, r.contact_email || '',
       r.phone || '', r.address || '', r.country || '', r.status || 'active']
    );
    created++;
  }
  res.json({ created, skipped, errors });
}));

// ------------------------------------------------------------------- //
// Claims
// ------------------------------------------------------------------- //
const CLAIM_SELECT = `
  SELECT c.id, c.claim_number, c.policy_id, p.policy_number, p.insured_name,
         p.line_of_business, c.claim_type, c.date_of_loss, c.reported_date,
         c.description, c.amount_claimed, c.amount_approved, c.status,
         c.handler, c.created_at
  FROM claims c
  JOIN policies p ON p.id = c.policy_id`;
const CLAIM_STATUSES = new Set(['open', 'under_review', 'approved', 'settled', 'rejected']);
const CLAIM_COLS = ['claim_type', 'date_of_loss', 'reported_date', 'description',
  'amount_claimed', 'amount_approved', 'status'];

app.get('/api/claims', currentUser, wrap(async (req, res) => {
  const { status, policy_id, q, lob } = req.query;
  const clauses = [];
  const params = [];
  if (status) { params.push(status); clauses.push(`c.status = $${params.length}`); }
  if (policy_id) { params.push(policy_id); clauses.push(`c.policy_id = $${params.length}`); }
  if (lob) { params.push(lob); clauses.push(`p.line_of_business = $${params.length}`); }
  if (q) {
    params.push(`%${q}%`);
    clauses.push(`(c.claim_number ILIKE $${params.length} OR p.insured_name ILIKE $${params.length})`);
  }
  let sql = CLAIM_SELECT + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '');
  sql += ' ORDER BY c.id DESC';
  const { rows } = await db.query(sql, params);
  res.json(rows);
}));

app.get('/api/claims/:id', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query(CLAIM_SELECT + ' WHERE c.id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ detail: 'Claim not found' });
  res.json(rows[0]);
}));

async function nextClaimNumber(policyId) {
  const lob = await lobOfPolicy(policyId);
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n FROM claims c JOIN policies p ON p.id=c.policy_id WHERE p.line_of_business=$1`, [lob]);
  return `CL${LOB_PREFIX[lob]}-${yy()}-${String(rows[0].n + 1).padStart(4, '0')}`;
}

app.post('/api/claims', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.policy_id || !b.date_of_loss) return res.status(400).json({ detail: 'policy_id and date_of_loss are required' });
  if (b.status && !CLAIM_STATUSES.has(b.status)) return res.status(400).json({ detail: 'Invalid status' });
  const number = await nextClaimNumber(b.policy_id);
  const { rows } = await db.query(
    `INSERT INTO claims
       (claim_number, policy_id, claim_type, date_of_loss, reported_date,
        description, amount_claimed, amount_approved, status, handler)
     VALUES ($1,$2,$3,$4,COALESCE($5, CURRENT_DATE),$6,$7,$8,$9,$10) RETURNING id`,
    [number, b.policy_id, b.claim_type || '', b.date_of_loss, b.reported_date || null,
     b.description || '', b.amount_claimed || 0, b.amount_approved || 0, b.status || 'open', req.user.sub]
  );
  const full = await db.query(CLAIM_SELECT + ' WHERE c.id = $1', [rows[0].id]);
  res.status(201).json(full.rows[0]);
}));

app.put('/api/claims/:id', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  CLAIM_COLS.forEach((c) => {
    if (b[c] !== undefined && b[c] !== null) { params.push(b[c]); sets.push(`${c} = $${params.length}`); }
  });
  if (!sets.length) return res.status(400).json({ detail: 'No fields to update' });
  params.push(req.params.id);
  const r = await db.query(`UPDATE claims SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  if (r.rowCount === 0) return res.status(404).json({ detail: 'Claim not found' });
  const full = await db.query(CLAIM_SELECT + ' WHERE c.id = $1', [req.params.id]);
  res.json(full.rows[0]);
}));

// ------------------------------------------------------------------- //
// Lines of business
// ------------------------------------------------------------------- //
app.get('/api/lob/:code/summary', currentUser, wrap(async (req, res) => {
  const code = req.params.code;
  if (!LOB_CODES.has(code)) return res.status(404).json({ detail: 'Unknown line of business' });
  const pol = await db.query(
    'SELECT COUNT(*)::int AS policies, COALESCE(SUM(premium),0)::float AS premium FROM policies WHERE line_of_business = $1',
    [code]
  );
  const endo = await db.query(
    `SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE e.status='pending')::int AS pending
       FROM endorsements e JOIN policies p ON p.id = e.policy_id WHERE p.line_of_business = $1`,
    [code]
  );
  const cl = await db.query(
    `SELECT COUNT(*)::int AS n FROM claims c JOIN policies p ON p.id = c.policy_id WHERE p.line_of_business = $1`,
    [code]
  );
  res.json({
    code,
    policies: pol.rows[0].policies,
    premium: pol.rows[0].premium,
    endorsements: endo.rows[0].n,
    pending: endo.rows[0].pending,
    claims: cl.rows[0].n,
  });
}));

// ------------------------------------------------------------------- //
// Dashboard
// ------------------------------------------------------------------- //
app.get('/api/dashboard/stats', currentUser, wrap(async (_req, res) => {
  const s = await db.query('SELECT status, COUNT(*)::int AS n FROM endorsements GROUP BY status');
  const byStatus = Object.fromEntries(s.rows.map((r) => [r.status, r.n]));
  const p = await db.query('SELECT COUNT(*)::int AS n FROM policies');
  const t = await db.query('SELECT COUNT(*)::int AS n FROM endorsements');
  const en = await db.query('SELECT COUNT(*)::int AS n FROM entities');
  const cl = await db.query('SELECT COUNT(*)::int AS n FROM claims');
  res.json({
    total_endorsements: t.rows[0].n,
    total_policies: p.rows[0].n,
    total_entities: en.rows[0].n,
    total_claims: cl.rows[0].n,
    draft: byStatus.draft || 0,
    pending: byStatus.pending || 0,
    approved: byStatus.approved || 0,
    rejected: byStatus.rejected || 0,
  });
}));

// ------------------------------------------------------------------- //
// Endorsements
// ------------------------------------------------------------------- //
const END_SELECT = `
  SELECT e.id, e.endorsement_number, e.policy_id, p.policy_number, p.insured_name,
         p.line_of_business, p.product, e.type_id, t.name AS type_name, e.effective_date,
         e.description, e.premium_adjustment, e.reason, e.meta, e.status, e.created_by,
         e.approved_by, e.created_at, e.approved_at
  FROM endorsements e
  JOIN policies p ON p.id = e.policy_id
  JOIN endorsement_types t ON t.id = e.type_id`;

app.get('/api/endorsements', currentUser, wrap(async (req, res) => {
  const { status, policy_id, q, lob } = req.query;
  const clauses = [];
  const params = [];
  if (status) { params.push(status); clauses.push(`e.status = $${params.length}`); }
  if (policy_id) { params.push(policy_id); clauses.push(`e.policy_id = $${params.length}`); }
  if (lob) { params.push(lob); clauses.push(`p.line_of_business = $${params.length}`); }
  if (q) {
    params.push(`%${q}%`);
    clauses.push(`(e.endorsement_number ILIKE $${params.length} OR p.insured_name ILIKE $${params.length})`);
  }
  let sql = END_SELECT + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '');
  sql += ' ORDER BY e.id DESC';
  const { rows } = await db.query(sql, params);
  res.json(rows);
}));

app.get('/api/endorsements/:id', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query(END_SELECT + ' WHERE e.id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ detail: 'Endorsement not found' });
  res.json(rows[0]);
}));

async function nextNumber(policyId) {
  const lob = await lobOfPolicy(policyId);
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n FROM endorsements e JOIN policies p ON p.id=e.policy_id WHERE p.line_of_business=$1`, [lob]);
  return `EN${LOB_PREFIX[lob]}-${yy()}-${String(rows[0].n + 1).padStart(4, '0')}`;
}

app.post('/api/endorsements', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  const number = await nextNumber(b.policy_id);
  const { rows } = await db.query(
    `INSERT INTO endorsements
       (endorsement_number, policy_id, type_id, effective_date,
        description, premium_adjustment, reason, meta, status, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING id`,
    [number, b.policy_id, b.type_id, b.effective_date,
     b.description || '', b.premium_adjustment || 0, b.reason || '',
     JSON.stringify(b.meta || {}), b.status || 'draft', req.user.sub]
  );
  const { rows: full } = await db.query(END_SELECT + ' WHERE e.id = $1', [rows[0].id]);
  res.status(201).json(full[0]);
}));

app.put('/api/endorsements/:id', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  const cols = ['type_id', 'effective_date', 'description', 'premium_adjustment', 'reason', 'status'];
  const sets = [];
  const params = [];
  cols.forEach((c) => {
    if (b[c] !== undefined && b[c] !== null) {
      params.push(b[c]);
      sets.push(`${c} = $${params.length}`);
    }
  });
  if (b.meta !== undefined && b.meta !== null) {
    params.push(JSON.stringify(b.meta)); sets.push(`meta = $${params.length}::jsonb`);
  }
  if (!sets.length) return res.status(400).json({ detail: 'No fields to update' });
  params.push(req.params.id);
  const r = await db.query(
    `UPDATE endorsements SET ${sets.join(', ')} WHERE id = $${params.length}`, params
  );
  if (r.rowCount === 0) return res.status(404).json({ detail: 'Endorsement not found' });
  const { rows } = await db.query(END_SELECT + ' WHERE e.id = $1', [req.params.id]);
  res.json(rows[0]);
}));

async function setDecision(req, res, status) {
  const r = await db.query(
    `UPDATE endorsements SET status=$1, approved_by=$2, approved_at=NOW()
     WHERE id=$3 AND status='pending'`,
    [status, req.user.sub, req.params.id]
  );
  if (r.rowCount === 0) {
    return res.status(409).json({ detail: "Endorsement not found or not in 'pending' status" });
  }
  const { rows } = await db.query(END_SELECT + ' WHERE e.id = $1', [req.params.id]);
  res.json(rows[0]);
}

app.post('/api/endorsements/:id/approve', currentUser, requireApprover,
  wrap((req, res) => setDecision(req, res, 'approved')));

app.post('/api/endorsements/:id/reject', currentUser, requireApprover,
  wrap((req, res) => setDecision(req, res, 'rejected')));

// ---- Documents (attachments tab) ----------------------------------
app.get('/api/endorsements/:id/folders', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM endorsement_folders WHERE endorsement_id = $1 ORDER BY id', [req.params.id]);
  res.json(rows);
}));
app.post('/api/endorsements/:id/folders', currentUser, wrap(async (req, res) => {
  const name = ((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ detail: 'name is required' });
  const end = await db.query('SELECT 1 FROM endorsements WHERE id = $1', [req.params.id]);
  if (!end.rows[0]) return res.status(404).json({ detail: 'Endorsement not found' });
  const { rows } = await db.query('INSERT INTO endorsement_folders (endorsement_id, name) VALUES ($1,$2) RETURNING *', [req.params.id, name]);
  res.status(201).json(rows[0]);
}));
app.delete('/api/endorsements/:id/folders/:folderId', currentUser, wrap(async (req, res) => {
  const r = await db.query('DELETE FROM endorsement_folders WHERE id = $1 AND endorsement_id = $2', [req.params.folderId, req.params.id]);
  if (r.rowCount === 0) return res.status(404).json({ detail: 'Folder not found' });
  res.json({ deleted: Number(req.params.folderId) });
}));

app.get('/api/endorsements/:id/documents', currentUser, wrap(async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM endorsement_documents WHERE endorsement_id = $1 ORDER BY id', [req.params.id]);
  res.json(rows);
}));

app.post('/api/endorsements/:id/documents', currentUser, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.file_name || !b.file_name.trim()) return res.status(400).json({ detail: 'file_name is required' });
  const end = await db.query('SELECT 1 FROM endorsements WHERE id = $1', [req.params.id]);
  if (!end.rows[0]) return res.status(404).json({ detail: 'Endorsement not found' });
  const { rows } = await db.query(
    `INSERT INTO endorsement_documents
       (endorsement_id, folder_id, file_name, document_type, size_kb, expiry_date, uploaded_by, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.params.id, b.folder_id || null, b.file_name.trim(), b.document_type || '',
     b.size_kb || null, b.expiry_date || null, b.uploaded_by || '', b.note || '']
  );
  res.status(201).json(rows[0]);
}));

app.delete('/api/endorsements/:id/documents/:docId', currentUser, wrap(async (req, res) => {
  const r = await db.query(
    'DELETE FROM endorsement_documents WHERE id = $1 AND endorsement_id = $2',
    [req.params.docId, req.params.id]
  );
  if (r.rowCount === 0) return res.status(404).json({ detail: 'Document not found' });
  res.json({ deleted: Number(req.params.docId) });
}));

// ------------------------------------------------------------------- //
// Complete UI (frontend/index.html) state: one JSONB array per collection
// ------------------------------------------------------------------- //
const UI_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

async function ensureUiTables() {
  await db.query(`CREATE TABLE IF NOT EXISTS ui_collections (
    name TEXT PRIMARY KEY, data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`);
}

app.get('/api/ui-state', currentUser, wrap(async (_req, res) => {
  const { rows } = await db.query('SELECT name, data FROM ui_collections');
  const collections = {};
  rows.forEach((r) => { collections[r.name] = r.data; });
  res.json({ initialized: rows.length > 0, collections });
}));

app.put('/api/ui-state', currentUser, wrap(async (req, res) => {
  const cols = req.body && req.body.collections;
  if (!cols || typeof cols !== 'object' || Array.isArray(cols)) {
    return res.status(400).json({ detail: 'Body must be {"collections": {name: data}}' });
  }
  const names = Object.keys(cols);
  const bad = names.find((n) => !UI_NAME_RE.test(n));
  if (bad) return res.status(400).json({ detail: `Invalid collection name: ${bad}` });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    for (const n of names) {
      await client.query(
        `INSERT INTO ui_collections (name, data, updated_at, updated_by)
         VALUES ($1, $2::jsonb, now(), $3)
         ON CONFLICT (name) DO UPDATE
           SET data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [n, JSON.stringify(cols[n]), req.user.username]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ saved: names });
}));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 8001;
ensureUiTables()
  .catch((err) => console.error('Could not create ui_collections table:', err.message))
  .finally(() => app.listen(PORT, () => console.log(`Node API listening on http://localhost:${PORT}`)));
