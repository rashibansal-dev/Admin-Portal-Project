-- =====================================================================
-- Endorsements Management System - PostgreSQL schema + seed data
-- Target: PostgreSQL 13+
-- Usage:  createdb endorsements_db
--         psql -d endorsements_db -f schema.sql
-- =====================================================================

BEGIN;

-- Clean slate (safe to re-run) -----------------------------------------
DROP TABLE IF EXISTS claims              CASCADE;
DROP TABLE IF EXISTS endorsement_documents CASCADE;
DROP TABLE IF EXISTS endorsement_folders CASCADE;
DROP TABLE IF EXISTS endorsements        CASCADE;
DROP TABLE IF EXISTS endorsement_types   CASCADE;
DROP TABLE IF EXISTS policy_installments CASCADE;
DROP TABLE IF EXISTS policy_members      CASCADE;
DROP TABLE IF EXISTS policy_risks        CASCADE;
DROP TABLE IF EXISTS policies            CASCADE;
DROP TABLE IF EXISTS entities            CASCADE;
DROP TABLE IF EXISTS users               CASCADE;

-- ---------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------
CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(120) NOT NULL UNIQUE,
    -- password_hash holds a bcrypt hash. The seed rows below all use the
    -- plaintext password "password123" so you can log in immediately.
    password_hash VARCHAR(255) NOT NULL,
    full_name     VARCHAR(120) NOT NULL,
    role          VARCHAR(20)  NOT NULL DEFAULT 'agent'
                  CHECK (role IN ('agent', 'approver', 'admin')),
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- entities  (parties/organizations: clients, insurers, brokers, …)
-- ---------------------------------------------------------------------
CREATE TABLE entities (
    id            SERIAL PRIMARY KEY,
    entity_code   VARCHAR(40)  NOT NULL UNIQUE,     -- display ref, e.g. EI-00042
    name          VARCHAR(160) NOT NULL,
    entity_type   VARCHAR(30)  NOT NULL DEFAULT 'client'
                  CHECK (entity_type IN ('client', 'insurer', 'broker', 'third_party')),
    -- Entity Details tab
    registration_type VARCHAR(20) NOT NULL DEFAULT 'Corporate'   -- Corporate | Individual
                  CHECK (registration_type IN ('Corporate', 'Individual')),
    source        VARCHAR(40),                       -- Direct, Referral, …
    source_details VARCHAR(160),
    street_address VARCHAR(200),
    area_zone     VARCHAR(120),
    po_box        VARCHAR(40),
    city          VARCHAR(120),
    country       VARCHAR(80),
    phone         VARCHAR(40),
    contact_email VARCHAR(120),
    -- Corporate Details tab
    trade_license_no VARCHAR(60),
    trading_name  VARCHAR(160),
    trn_number    VARCHAR(40),
    industry_class VARCHAR(80),
    industry_segment VARCHAR(120),
    domain_name   VARCHAR(120),
    corporate_type VARCHAR(40),
    number_of_lives INTEGER,
    is_group_entity BOOLEAN NOT NULL DEFAULT FALSE,
    parent_id     INTEGER      REFERENCES entities (id) ON DELETE SET NULL,
    -- Servicing Team tab (array of {role, visible_to_client, handler, manager})
    servicing_team JSONB       NOT NULL DEFAULT '[]',
    address       VARCHAR(240),                      -- legacy single-line (kept)
    status        VARCHAR(20)  NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'inactive')),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_entities_name ON entities (name);
CREATE INDEX idx_entities_type ON entities (entity_type);
CREATE INDEX idx_entities_code ON entities (entity_code);

-- ---------------------------------------------------------------------
-- policies
-- ---------------------------------------------------------------------
CREATE TABLE policies (
    id             SERIAL PRIMARY KEY,
    policy_number  VARCHAR(40)  NOT NULL UNIQUE,   -- internal, e.g. PO-26-00040
    policy_ref     VARCHAR(60),                    -- insurer policy ref, e.g. 27798374985/2
    insured_name   VARCHAR(160) NOT NULL,
    entity_id      INTEGER      REFERENCES entities (id) ON DELETE SET NULL,
    account_code   VARCHAR(60),
    line_of_business VARCHAR(30) NOT NULL DEFAULT 'corporate_risk'
                   CHECK (line_of_business IN ('motor', 'corporate_risk', 'people_solutions')),
    product        VARCHAR(80)  NOT NULL,     -- display sub-line, e.g. Medical, Property
    insurer        VARCHAR(120) NOT NULL,
    policy_type    VARCHAR(30)  DEFAULT 'New',
    issue_date     DATE,
    date_of_supply DATE,
    inception_date DATE         NOT NULL,
    expiry_date    DATE         NOT NULL,
    branch         VARCHAR(60),
    ex_gratia_fund BOOLEAN      NOT NULL DEFAULT FALSE,
    is_reverse_flow BOOLEAN     NOT NULL DEFAULT FALSE,
    reverse_party  VARCHAR(120),
    source_opportunity VARCHAR(40),
    premium        NUMERIC(14,2) NOT NULL DEFAULT 0,
    currency       CHAR(3)      NOT NULL DEFAULT 'AED',
    -- Payment & Installments
    invoice_frequency VARCHAR(30) DEFAULT 'Annual',
    insurer_invoice_no VARCHAR(60),
    brokerage_tax_invoice VARCHAR(60),
    installments_count INTEGER DEFAULT 1,
    -- Endorsement Logic
    end_invoice_frequency VARCHAR(40) DEFAULT 'Per Transaction',
    end_invoice_case VARCHAR(40) DEFAULT 'Single Transaction',
    end_refund_calc VARCHAR(40) DEFAULT 'Prorated',
    end_additional_clause VARCHAR(40) DEFAULT '365 days',
    status         VARCHAR(20)  NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'pending', 'in_billing', 'placed', 'cancelled',
                                     'active', 'lapsed')),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_policies_insured ON policies (insured_name);
CREATE INDEX idx_policies_number  ON policies (policy_number);
CREATE INDEX idx_policies_lob     ON policies (line_of_business);

-- ---------------------------------------------------------------------
-- policy_risks  (Covered Risks / plans)
-- ---------------------------------------------------------------------
CREATE TABLE policy_risks (
    id             SERIAL PRIMARY KEY,
    policy_id      INTEGER      NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
    plan_name      VARCHAR(80)  NOT NULL,          -- e.g. Gold (SME)
    category       VARCHAR(60),                    -- Gold, Silver
    subline_of_business VARCHAR(60),               -- SME
    number_of_lives INTEGER,
    sum_insured    NUMERIC(16,2),
    deductible     VARCHAR(80),
    coinsurance    VARCHAR(80),
    network        VARCHAR(80),
    taxable        NUMERIC(14,2) DEFAULT 0,
    non_taxable    NUMERIC(14,2) DEFAULT 0,
    vat_type       VARCHAR(20)  DEFAULT '5%',
    vat_amount     NUMERIC(14,2) DEFAULT 0,
    total_payable  NUMERIC(14,2) DEFAULT 0,
    premium_remarks VARCHAR(240),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_prisk_policy ON policy_risks (policy_id);

-- ---------------------------------------------------------------------
-- policy_members  (Insured Members Census)
-- ---------------------------------------------------------------------
CREATE TABLE policy_members (
    id             SERIAL PRIMARY KEY,
    policy_id      INTEGER      NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
    employee_id    VARCHAR(40),
    first_name     VARCHAR(80),
    middle_name    VARCHAR(80),
    last_name      VARCHAR(80),
    relation       VARCHAR(20)  DEFAULT 'Principal', -- Principal | Spouse | Child
    date_of_birth  DATE,
    gender         VARCHAR(10),
    marital_status VARCHAR(20),
    nationality    VARCHAR(80),
    emirates_id    VARCHAR(40),
    category       VARCHAR(60),
    source         VARCHAR(40)  DEFAULT 'Policy',  -- Policy | Endorsement
    status         VARCHAR(20)  DEFAULT 'Active',
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_pmem_policy ON policy_members (policy_id);

-- ---------------------------------------------------------------------
-- policy_installments  (Installment Schedule)
-- ---------------------------------------------------------------------
CREATE TABLE policy_installments (
    id             SERIAL PRIMARY KEY,
    policy_id      INTEGER      NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
    installment_no INTEGER      NOT NULL DEFAULT 1,
    ppw_date       DATE,                           -- premium warranty deadline
    due_date       DATE,
    amount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    currency       CHAR(3)      NOT NULL DEFAULT 'AED',
    status         VARCHAR(20)  NOT NULL DEFAULT 'Due',
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_pinst_policy ON policy_installments (policy_id);

-- ---------------------------------------------------------------------
-- endorsement_types  (lookup)
-- ---------------------------------------------------------------------
CREATE TABLE endorsement_types (
    id          SERIAL PRIMARY KEY,
    code        VARCHAR(30)  NOT NULL UNIQUE,
    name        VARCHAR(80)  NOT NULL,
    description TEXT
);

-- ---------------------------------------------------------------------
-- endorsements
-- ---------------------------------------------------------------------
CREATE TABLE endorsements (
    id                 SERIAL PRIMARY KEY,
    endorsement_number VARCHAR(40)  NOT NULL UNIQUE,
    policy_id          INTEGER      NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
    type_id            INTEGER      NOT NULL REFERENCES endorsement_types (id),
    effective_date     DATE         NOT NULL,
    description        TEXT,
    premium_adjustment NUMERIC(14,2) NOT NULL DEFAULT 0,  -- +/- change to premium
    reason             VARCHAR(240),                      -- premium-tab: reason for adjustment
    meta               JSONB NOT NULL DEFAULT '{}',       -- rich Issue-Endorsement fields
    status             VARCHAR(20)  NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'pending', 'approved', 'rejected',
                                         'request', 'open', 'pending_client', 'pending_insurer',
                                         'pending_broker', 'in_billing', 'placed', 'cancelled')),
    created_by         INTEGER      REFERENCES users (id),
    approved_by        INTEGER      REFERENCES users (id),
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    approved_at        TIMESTAMPTZ
);

CREATE INDEX idx_end_policy ON endorsements (policy_id);
CREATE INDEX idx_end_status ON endorsements (status);
CREATE INDEX idx_end_number ON endorsements (endorsement_number);

-- ---------------------------------------------------------------------
-- endorsement_documents  (attachments tab — metadata only)
-- ---------------------------------------------------------------------
-- Folders group documents under an endorsement (e.g. per-member folders)
CREATE TABLE endorsement_folders (
    id             SERIAL PRIMARY KEY,
    endorsement_id INTEGER     NOT NULL REFERENCES endorsements (id) ON DELETE CASCADE,
    name           VARCHAR(200) NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_endfolder_end ON endorsement_folders (endorsement_id);

CREATE TABLE endorsement_documents (
    id             SERIAL PRIMARY KEY,
    endorsement_id INTEGER     NOT NULL REFERENCES endorsements (id) ON DELETE CASCADE,
    folder_id      INTEGER     REFERENCES endorsement_folders (id) ON DELETE SET NULL,
    file_name      VARCHAR(200) NOT NULL,
    document_type  VARCHAR(60),                 -- Endorsement Slip, Invoice, Schedule, …
    size_kb        INTEGER,
    expiry_date    DATE,
    uploaded_by    VARCHAR(120),
    note           VARCHAR(240),
    uploaded_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_enddoc_end ON endorsement_documents (endorsement_id);

-- ---------------------------------------------------------------------
-- claims
-- ---------------------------------------------------------------------
CREATE TABLE claims (
    id             SERIAL PRIMARY KEY,
    claim_number   VARCHAR(40)  NOT NULL UNIQUE,
    policy_id      INTEGER      NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
    claim_type     VARCHAR(60),                 -- Accident, Theft, Damage, Medical, Liability, Other
    date_of_loss   DATE         NOT NULL,
    reported_date  DATE         NOT NULL DEFAULT CURRENT_DATE,
    description    TEXT,
    amount_claimed  NUMERIC(14,2) NOT NULL DEFAULT 0,
    amount_approved NUMERIC(14,2) NOT NULL DEFAULT 0,
    status         VARCHAR(20)  NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'under_review', 'approved', 'settled', 'rejected')),
    handler        INTEGER      REFERENCES users (id),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_claims_policy ON claims (policy_id);
CREATE INDEX idx_claims_status ON claims (status);
CREATE INDEX idx_claims_number ON claims (claim_number);

-- =====================================================================
-- Seed data
-- =====================================================================

-- All seed users share the password "password123".
-- The hash below is PBKDF2-HMAC-SHA256 (200k iterations), format:
--   pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>
-- Both the Python and Node backends verify this exact format.
INSERT INTO users (username, email, password_hash, full_name, role) VALUES
 ('admin',  'admin@example.com',  'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'System Administrator', 'admin'),
 ('agarcia','agarcia@example.com', 'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Ana Garcia',          'agent'),
 ('bchen',  'bchen@example.com',   'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Brian Chen',          'approver'),
 ('knaureckas','knaureckas@example.com','pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Kestutis Naureckas', 'approver'),
 ('ddeshmukh', 'ddeshmukh@example.com', 'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Dheeraj S Deshmukh', 'agent'),
 ('bjaalouki', 'bjaalouki@example.com', 'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Bernard Jaalouki',   'agent'),
 ('rkambris',  'rkambris@example.com',  'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Razan Kambris',      'agent'),
 ('skapur',    'skapur@example.com',    'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Sumit Kapur',        'agent'),
 ('vmohan',    'vmohan@example.com',    'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Vani Mohan',         'agent'),
 ('rzoghby',   'rzoghby@example.com',   'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Rima Zoghby',        'agent'),
 ('slal',      'slal@example.com',      'pbkdf2_sha256$200000$a1b2c3d4e5f60718293a4b5c6d7e8f90$4f95e07dadbb2b584ac863acb53af93dc4a449e3fb203477302b3d787ad8f74c', 'Suchith Lal',        'agent');

INSERT INTO entities
 (entity_code, name, entity_type, registration_type, source, street_address, city, country, phone, contact_email,
  trade_license_no, trn_number, industry_class, industry_segment, corporate_type, number_of_lives, status) VALUES
 ('EI-00001', 'Acme Manufacturing Ltd',  'client', 'Corporate', 'Direct',   '500 Industrial Way', 'Chicago',       'United States', '+1-312-555-0101', 'risk@acme.example',          'CN-1029881', '100234899100003', 'Manufacturing',   'Industrial Equipment',        'Enterprise', 1200, 'active'),
 ('EI-00002', 'Blue Harbor Logistics',   'client', 'Corporate', 'Referral', '14 Harbour Road',    'Seattle',       'United States', '+1-206-555-0144', 'ops@blueharbor.example',     'CN-2048112', '100234899100010', 'Transport',       'Freight & Logistics',         'SME',        340, 'active'),
 ('EI-00003', 'Sunrise Hospitality Grp', 'client', 'Corporate', 'Direct',   '8 Kingsway',         'London',        'United Kingdom','+44-20-7946-0102','admin@sunrisehg.example',    'CN-3391002', '100234899100027', 'Hospitality',     'Hotels & Resorts',            'Enterprise', 880,  'active'),
 ('EI-00004', 'Fleetwise Transport Co',  'client', 'Corporate', 'Direct',   '2200 Logistics Pkwy','Dallas',        'United States', '+1-972-555-0190', 'fleet@fleetwise.example',    'CN-4410233', '100234899100034', 'Transport',       'Fleet Operations',            'SME',        210,  'active'),
 ('EI-00005', 'Greenfield Energy Inc',   'client', 'Corporate', 'Referral', '90 Power Plant Rd',  'Houston',       'United States', '+1-713-555-0177', 'insurance@greenfield.example','CN-5523114','100234899100041', 'Energy',          'Power Generation',            'Enterprise', 1500, 'active'),
 ('EI-00006', 'Northbridge Insurance',   'insurer', 'Corporate', 'Direct',  '1 Insurance Plaza',  'Hartford',      'United States', '+1-800-555-0120', 'uw@northbridge.example',     NULL, NULL, 'Insurance', 'Carrier', 'Enterprise', NULL, 'active'),
 ('EI-00007', 'Oceanic Underwriters',    'insurer', 'Corporate', 'Direct',  '30 St Mary Axe',     'London',        'United Kingdom','+44-20-7946-0199','marine@oceanic.example',     NULL, NULL, 'Insurance', 'Carrier', 'Enterprise', NULL, 'active'),
 ('EI-00008', 'Meridian Assurance',      'insurer', 'Corporate', 'Direct',  '77 Peachtree St',    'Atlanta',       'United States', '+1-404-555-0133', 'contact@meridian.example',   NULL, NULL, 'Insurance', 'Carrier', 'Enterprise', NULL, 'active'),
 ('EI-00009', 'Pinnacle Broking LLP',    'broker',  'Corporate', 'Direct',  '45 Broad St',        'New York',      'United States', '+1-212-555-0166', 'service@pinnacle.example',   NULL, NULL, 'Broking',   'Reinsurance', 'SME', NULL, 'active'),
 ('EI-00010', 'Northwind Retail Group',  'client', 'Corporate', 'Direct',   '300 Market St',      'Chicago',       'United States', '+1-312-555-0211', 'hr@northwind.example',       'CN-6612001', '100234899100058', 'Retail',          'General Trading & Distribution','Enterprise', 2400, 'active'),
 ('EI-00011', 'Vertex Software Inc',     'client', 'Corporate', 'Referral', '1 Tech Loop',        'San Francisco', 'United States', '+1-415-555-0233', 'people@vertex.example',      'CN-7720114', '100234899100065', 'Technology',      'Software & SaaS',             'SME',        450,  'active'),
 ('EI-00012', 'City Cabs Ltd',           'client', 'Corporate', 'Direct',   '70 Euston Rd',       'London',        'United Kingdom','+44-20-7946-0255','fleet@citycabs.example',     'CN-8831225', '100234899100072', 'Transport',       'Taxi & Mobility',             'SME',        160,  'active');

-- Default servicing team (Producer handled) on the first client entity
UPDATE entities SET servicing_team =
  '[{"role":"Producer","visible_to_client":true,"handler":"Dheeraj S Deshmukh","manager":"Kestutis Naureckas"},
    {"role":"Placement","visible_to_client":false,"handler":"","manager":""},
    {"role":"Compliance","visible_to_client":false,"handler":"","manager":""},
    {"role":"Customer Rel.","visible_to_client":true,"handler":"Ana Garcia","manager":""},
    {"role":"Onboarding","visible_to_client":false,"handler":"","manager":""},
    {"role":"Housekeeping","visible_to_client":false,"handler":"","manager":""}]'::jsonb
  WHERE entity_code = 'EI-00001';

INSERT INTO policies
 (policy_number, insured_name, product, insurer, inception_date, expiry_date, premium, currency, status) VALUES
 ('PO-26-00001', 'Acme Manufacturing Ltd',  'Property',         'Northbridge Insurance', '2026-01-01', '2026-12-31', 48500.00, 'USD', 'active'),
 ('PO-26-00002', 'Blue Harbor Logistics',   'Marine Cargo',     'Oceanic Underwriters',  '2026-02-15', '2027-02-14', 23750.00, 'USD', 'active'),
 ('PO-26-00003', 'Sunrise Hospitality Grp', 'General Liability','Meridian Assurance',    '2026-03-01', '2027-02-28', 31200.00, 'USD', 'active'),
 ('PO-26-00004', 'Fleetwise Transport Co',  'Motor Fleet',      'Northbridge Insurance', '2026-04-10', '2027-04-09', 67800.00, 'USD', 'active'),
 ('PO-26-00005', 'Greenfield Energy Inc',   'Engineering',      'Meridian Assurance',    '2026-05-20', '2027-05-19', 89900.00, 'USD', 'active'),
 ('PO-26-00006', 'Northwind Retail Group',  'Group Medical',    'Zenith Health',         '2026-06-01', '2027-05-31', 54000.00, 'USD', 'active'),
 ('PO-26-00007', 'Vertex Software Inc',     'Group Life',       'Meridian Assurance',    '2026-07-01', '2027-06-30', 28000.00, 'USD', 'active'),
 ('PO-26-00008', 'City Cabs Ltd',           'Motor Fleet',      'Northbridge Insurance', '2026-08-01', '2027-07-31', 41000.00, 'USD', 'active');

-- Link each policy to its insured entity (matched by name).
UPDATE policies p SET entity_id = e.id
  FROM entities e WHERE e.name = p.insured_name AND e.entity_type = 'client';

-- Policy lifecycle statuses: Draft → Pending → In Billing → Placed → Cancelled
UPDATE policies SET status = 'pending' WHERE status = 'active';
UPDATE policies SET status = 'placed'     WHERE policy_number IN ('PO-26-00006', 'PO-26-00001');
UPDATE policies SET status = 'in_billing' WHERE policy_number = 'PO-26-00003';
UPDATE policies SET status = 'draft'      WHERE policy_number = 'PO-26-00007';

-- Assign line of business from the product.
UPDATE policies SET line_of_business = 'motor'            WHERE product IN ('Motor Fleet');
UPDATE policies SET line_of_business = 'people_solutions' WHERE product IN ('Group Medical', 'Group Life');
UPDATE policies SET line_of_business = 'corporate_risk'
  WHERE product IN ('Property', 'Marine Cargo', 'General Liability', 'Engineering');

INSERT INTO endorsement_types (code, name, description) VALUES
 ('ADD_INSURED',  'Addition of Insured',   'Add a named insured or additional interest to the policy.'),
 ('DEL_INSURED',  'Deletion of Insured',   'Remove a named insured from the policy.'),
 ('SUM_INCREASE', 'Increase in Sum Insured','Increase the sum insured / limit of indemnity.'),
 ('SUM_DECREASE', 'Decrease in Sum Insured','Decrease the sum insured / limit of indemnity.'),
 ('ADDR_CHANGE',  'Change of Address',     'Update the risk address or correspondence address.'),
 ('PREMIUM_ADJ',  'Premium Adjustment',    'Adjust premium without other structural change.'),
 ('CANCELLATION', 'Cancellation',          'Cancel the policy mid-term.');

INSERT INTO endorsements
 (endorsement_number, policy_id, type_id, effective_date, description, premium_adjustment, status, created_by, approved_by, approved_at) VALUES
 ('ENCR-26-0001', 1, 3, '2026-06-01', 'Increase building sum insured to USD 2.5M following valuation.', 4200.00,  'approved', 2, 3, '2026-06-03 10:15:00+00'),
 ('ENCR-26-0002', 2, 1, '2026-07-12', 'Add consignee Blue Harbor East as additional insured.',          0.00,     'approved', 2, 3, '2026-07-13 09:00:00+00'),
 ('ENMO-26-0001', 4, 1, '2026-08-05', 'Add 3 new vehicles to the motor fleet schedule.',                5400.00,  'pending',  2, NULL, NULL),
 ('ENCR-26-0003', 3, 5, '2026-08-20', 'Change of registered risk address to 14 Harbour Road.',          0.00,     'draft',    2, NULL, NULL),
 ('ENCR-26-0004', 5, 4, '2026-09-10', 'Reduce machinery breakdown limit per client request.',          -3100.00,  'rejected', 2, 3, '2026-09-11 14:30:00+00');

-- Premium-tab reasons for a couple of endorsements
UPDATE endorsements SET reason = 'Revaluation uplift'       WHERE endorsement_number = 'ENCR-26-0001';
UPDATE endorsements SET reason = 'Additional vehicles'      WHERE endorsement_number = 'ENMO-26-0001';
UPDATE endorsements SET reason = 'Client-requested reduction' WHERE endorsement_number = 'ENCR-26-0004';

-- People Solutions endorsements with the rich Issue-Endorsement fields (meta)
INSERT INTO endorsements
 (endorsement_number, policy_id, type_id, effective_date, description, premium_adjustment, status, created_by, meta) VALUES
 ('ENPS-26-0001', 6, 1, '2026-05-01', 'Member Addition', 1050.00, 'cancelled', 2,
   '{"sub_type":"Member Addition","endorsement_class":"Financial","inception_date":"2026-05-01","expiry_date":"2027-03-31","currency":"USD","premium_taxable":1000,"vat":50,"payable_amount":1050,"insurer_invoice_no":"IN-IN-2983912","brokerage_tax_invoice":"BR-001-202","insurer_ref":"","card_status":"","brokerage_type":"Rate","brokerage_rate":10,"members_count":0}'::jsonb),
 ('ENPS-26-0002', 6, 2, '2026-07-15', 'Member Deletion', 1050.00, 'in_billing', 2,
   '{"sub_type":"Member Deletion","endorsement_class":"Financial","inception_date":"2026-07-15","expiry_date":"2027-03-31","currency":"USD","premium_taxable":1000,"vat":50,"payable_amount":1050,"insurer_invoice_no":"IN-IN-2983920","brokerage_tax_invoice":"BR-001-205","brokerage_type":"Rate","brokerage_rate":10,"members_count":1}'::jsonb);

-- Sample attachments (Documents tab)
INSERT INTO endorsement_documents (endorsement_id, file_name, note) VALUES
 (1, 'valuation-report-2026.pdf', 'Surveyor valuation supporting the increase'),
 (1, 'signed-endorsement-001.pdf','Client-signed endorsement schedule'),
 (3, 'vehicle-schedule.xlsx',      'List of 3 vehicles being added');

-- Folders + documents for ENPS-26-0001 (shows "Documents 3")
INSERT INTO endorsement_folders (endorsement_id, name)
SELECT id, 'PO2600006-E0001 - Sabeer Alma shaikh' FROM endorsements WHERE endorsement_number='ENPS-26-0001';
INSERT INTO endorsement_folders (endorsement_id, name)
SELECT id, 'PO2600006-E0002 - harsh diya sharma' FROM endorsements WHERE endorsement_number='ENPS-26-0001';

INSERT INTO endorsement_documents (endorsement_id, file_name, document_type, size_kb, uploaded_by, uploaded_at)
SELECT id, 'ENPS-26-0001 - Endorsement Slip.pdf', 'Endorsement Slip', 940, 'Dheeraj S Deshmukh', '2026-05-01' FROM endorsements WHERE endorsement_number='ENPS-26-0001';
INSERT INTO endorsement_documents (endorsement_id, file_name, document_type, size_kb, uploaded_by, uploaded_at)
SELECT id, 'insurer-invoice-IN-IN-2983912.pdf', 'Invoice', 320, 'Dheeraj S Deshmukh', '2026-05-02' FROM endorsements WHERE endorsement_number='ENPS-26-0001';
INSERT INTO endorsement_documents (endorsement_id, file_name, document_type, size_kb, uploaded_by, uploaded_at)
SELECT id, 'brokerage-tax-invoice-BR-001-202.pdf', 'Invoice', 280, 'Dheeraj S Deshmukh', '2026-05-02' FROM endorsements WHERE endorsement_number='ENPS-26-0001';

-- Sample claims (across lines of business)
INSERT INTO claims
 (claim_number, policy_id, claim_type, date_of_loss, reported_date, description, amount_claimed, amount_approved, status, handler) VALUES
 ('CLCR-26-0001', 1, 'Damage',    '2026-06-15', '2026-06-18', 'Fire damage to warehouse section B.',           15000.00,     0.00, 'open',         2),
 ('CLMO-26-0001', 4, 'Accident',  '2026-07-02', '2026-07-03', 'Fleet vehicle collision, third-party involved.', 8200.00,     0.00, 'under_review', 2),
 ('CLPS-26-0001', 6, 'Medical',   '2026-07-20', '2026-07-21', 'Group medical claim — inpatient treatment.',      3200.00,  3000.00, 'approved',     2),
 ('CLCR-26-0002', 2, 'Theft',     '2026-05-28', '2026-06-01', 'Cargo theft in transit at port.',                22000.00, 20000.00, 'settled',      2),
 ('CLMO-26-0002', 8, 'Accident',  '2026-09-05', '2026-09-06', 'Minor collision, claim outside policy terms.',    5000.00,     0.00, 'rejected',     2);

-- Enrich policies with workspace fields (UAE / AED context)
UPDATE policies SET branch='Dubai', currency='AED', policy_type='New', date_of_supply=inception_date,
                    issue_date=inception_date, source_opportunity='OP-26-00014'
  WHERE line_of_business = 'people_solutions';
UPDATE policies SET policy_ref='27798374985/2', account_code='ALW-1042-DXB | Group',
                    insurer='ADNIC', product='Medical', invoice_frequency='Annual'
  WHERE policy_number = 'PO-26-00006';

-- Covered risks (plans) for the medical policy
INSERT INTO policy_risks
 (policy_id, plan_name, category, subline_of_business, number_of_lives, sum_insured, vat_type, taxable, vat_amount, total_payable, premium_remarks)
VALUES
 (6, 'Gold (SME)',   'Gold',   'SME', 10, 1000000, '5%', 2500.00, 125.00, 2625.00, 'Standard SME gold plan'),
 (6, 'Silver (SME)', 'Silver', 'SME', 10,  500000, '5%', 1000.00,  50.00, 1050.00, 'Standard SME silver plan');

-- Installment schedule for the medical policy
INSERT INTO policy_installments (policy_id, installment_no, ppw_date, due_date, amount, currency, status)
VALUES (6, 1, '2027-01-29', '2026-12-30', 3675.00, 'AED', 'Due');

-- A couple of census members
INSERT INTO policy_members
 (policy_id, employee_id, first_name, last_name, relation, date_of_birth, gender, nationality, category, source, status)
VALUES
 (6, 'EMP-1001', 'Rahul',  'Sharma', 'Principal', '1988-04-12', 'Male',   'India',               'Gold',   'Policy', 'Active'),
 (6, 'EMP-1001', 'Priya',  'Sharma', 'Spouse',    '1990-09-23', 'Female', 'India',               'Gold',   'Policy', 'Active'),
 (6, 'EMP-1002', 'Omar',   'Haddad', 'Principal', '1985-01-30', 'Male',   'United Arab Emirates','Silver', 'Policy', 'Active');

COMMIT;

-- Quick check:
-- SELECT e.endorsement_number, p.policy_number, t.name, e.status
-- FROM endorsements e
-- JOIN policies p ON p.id = e.policy_id
-- JOIN endorsement_types t ON t.id = e.type_id
-- ORDER BY e.id;

-- =====================================================================
-- UI UPDATE (Dec 2026): additive columns + tables for the refreshed
-- screens (entity stage/account code, policy brokerage & commission,
-- rich claim fields, policy documents, policy complaints).
-- Safe to re-run on an existing database; all statements are additive.
-- =====================================================================

-- Entities: Stage + Account Code (shown in Entities list & Policy Overview)
ALTER TABLE entities ADD COLUMN IF NOT EXISTS stage        TEXT DEFAULT 'Account';
ALTER TABLE entities ADD COLUMN IF NOT EXISTS account_code TEXT;

-- Policies: brokerage rate + producers commission sharing (Policy Financials / Overview)
ALTER TABLE policies ADD COLUMN IF NOT EXISTS brokerage_rate NUMERIC;
ALTER TABLE policies ADD COLUMN IF NOT EXISTS commission     JSONB DEFAULT '[]'::jsonb;
ALTER TABLE policies ADD COLUMN IF NOT EXISTS source_opportunity TEXT;

-- Claims: rich claim-request fields (Claim Request Overview + Edit modal)
ALTER TABLE claims ADD COLUMN IF NOT EXISTS request_type       TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS sub_type           TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS cover_type         TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS claim_handler      TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS requester_name     TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS requester_email    TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS claimant_name      TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS claimant_type      TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS card_number        TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS nature_of_treatment TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS assigned_adjuster  TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS loss_location      TEXT;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS reserve_amount     NUMERIC;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS currency           TEXT DEFAULT 'USD';
ALTER TABLE claims ADD COLUMN IF NOT EXISTS covered_entities   JSONB DEFAULT '[]'::jsonb;

-- Policy-level linked documents (Policy workspace -> Documents tab)
CREATE TABLE IF NOT EXISTS policy_documents (
  id            SERIAL PRIMARY KEY,
  policy_id     INTEGER REFERENCES policies(id) ON DELETE CASCADE,
  folder_id     INTEGER,
  file_name     TEXT NOT NULL,
  document_type TEXT,
  size_kb       INTEGER,
  expiry_date   DATE,
  uploaded_by   TEXT,
  uploaded_at   DATE DEFAULT CURRENT_DATE
);

-- Claim-level linked documents (Claim workspace -> Documents tab)
CREATE TABLE IF NOT EXISTS claim_documents (
  id            SERIAL PRIMARY KEY,
  claim_id      INTEGER REFERENCES claims(id) ON DELETE CASCADE,
  folder_id     INTEGER,
  file_name     TEXT NOT NULL,
  document_type TEXT,
  size_kb       INTEGER,
  expiry_date   DATE,
  uploaded_by   TEXT,
  uploaded_at   DATE DEFAULT CURRENT_DATE
);

-- Policy complaints (Policy workspace -> Complaints tab)
CREATE TABLE IF NOT EXISTS policy_complaints (
  id         SERIAL PRIMARY KEY,
  policy_id  INTEGER REFERENCES policies(id) ON DELETE CASCADE,
  ref        TEXT,
  subject    TEXT,
  status     TEXT DEFAULT 'Open',
  raised_at  DATE DEFAULT CURRENT_DATE
);

-- =====================================================================
-- UI UPDATE seed data: populate the new columns & tables so the
-- database-backed app shows the same content as the single-file UI.
-- =====================================================================

-- Entities: Stage + Account Code
UPDATE entities SET stage = 'Account' WHERE entity_type = 'client';
UPDATE entities SET stage = 'Insurer' WHERE entity_type = 'insurer';
UPDATE entities SET stage = 'Lead'    WHERE entity_type = 'broker';
UPDATE entities SET account_code = 'ALW-1041-DXB' WHERE entity_code = 'EI-00001';
UPDATE entities SET account_code = 'ALW-1042-DXB' WHERE entity_code = 'EI-00010';
UPDATE entities SET account_code = 'ALW-1043-DXB' WHERE entity_code = 'EI-00011';
UPDATE entities SET account_code = 'ALW-1044-LDN' WHERE entity_code = 'EI-00012';

-- Give every client entity a Producer so the Producer column / Servicing Team populate
UPDATE entities SET servicing_team =
  '[{"role":"Producer","visible_to_client":true,"handler":"Dheeraj S Deshmukh","manager":"Kestutis Naureckas"},
    {"role":"Placement","visible_to_client":false,"handler":"Ana Garcia","manager":""},
    {"role":"Customer Rel.","visible_to_client":false,"handler":"","manager":""}]'::jsonb
  WHERE entity_type = 'client' AND (servicing_team IS NULL OR servicing_team = '[]'::jsonb);

-- Policies: brokerage rate (10%) + producers commission sharing + source opportunity
UPDATE policies SET brokerage_rate = 10;
UPDATE policies SET commission =
  '[{"producer":"Kestutis Naureckas","handler":true,"share":50},
    {"producer":"Adeeb Alnaser","share":50}]'::jsonb
  WHERE policy_number = 'PO-26-00006';
UPDATE policies SET source_opportunity = 'OP-26-00014' WHERE policy_number = 'PO-26-00006';

-- Claims: rich claim-request fields
UPDATE claims c SET
  cover_type   = p.product,
  request_type = COALESCE(c.request_type, 'Loss Notification (FNOL)'),
  sub_type     = COALESCE(c.sub_type, 'Initial Submission'),
  claim_handler = COALESCE(c.claim_handler, c.handler, 'Suchith Lal'),
  requester_name = COALESCE(c.requester_name, 'Claims Requester'),
  requester_email = COALESCE(c.requester_email, 'claims@client.ae'),
  claimant_name = COALESCE(c.claimant_name, 'Claims Requester'),
  claimant_type = CASE WHEN p.line_of_business = 'people_solutions' THEN 'Principal' ELSE 'Corporate Insured' END,
  nature_of_treatment = CASE WHEN p.line_of_business = 'people_solutions' THEN 'Medical' ELSE 'Property & Asset Loss' END,
  assigned_adjuster = COALESCE(c.assigned_adjuster, 'Crawford & Company MENA'),
  loss_location = COALESCE(c.loss_location, 'Dubai, United Arab Emirates'),
  currency = COALESCE(c.currency, 'USD'),
  reserve_amount = COALESCE(c.reserve_amount, c.amount_claimed)
  FROM policies p WHERE p.id = c.policy_id;

-- A fully-populated corporate claim (first CLCR) matching the detail screen
UPDATE claims SET
  requester_name = 'Zaid Al-Harthy', requester_email = 'z.alharthy@masdar-services.ae',
  claimant_name = 'Zaid Al-Harthy', claimant_type = 'Corporate Insured',
  nature_of_treatment = 'Property & Asset Loss', cover_type = 'Property',
  claim_handler = 'Suchith Lal', assigned_adjuster = 'Crawford & Company MENA',
  loss_location = 'Abu Dhabi, United Arab Emirates', status = 'under_review',
  description = 'Sandstorm inverter cooling module damage at Substation 2.',
  covered_entities = '[{"name":"MASDAR SPECIALIZED TECHNICAL SERVICES O&M - L.L.C.","code":"EI-00001","primary":true},
                       {"name":"ADFEC Masdar","code":"EI-00002"}]'::jsonb
  WHERE claim_number = (SELECT claim_number FROM claims WHERE claim_number LIKE 'CLCR-%' ORDER BY id LIMIT 1);

-- A fully-populated people-solutions claim (first CLPS)
UPDATE claims SET
  requester_name = 'Rohan Malhotra', requester_email = 'rohan.malhotra@bikanerwala.me',
  claimant_name = 'Rohan Malhotra', claimant_type = 'Principal', card_number = 'CN001131rohan',
  nature_of_treatment = 'Dental', cover_type = 'Medical',
  request_type = 'Approval', sub_type = 'Escalation', claim_handler = 'Suchith Lal',
  assigned_adjuster = 'Charles Taylor Adjusting', loss_location = 'Dubai, United Arab Emirates',
  status = 'in_progress',
  description = 'Escalated pre-approval request for restorative dental procedure under EBP Basic schedule.'
  WHERE claim_number = (SELECT claim_number FROM claims WHERE claim_number LIKE 'CLPS-%' ORDER BY id LIMIT 1);

-- Policy documents (Policy workspace -> Documents tab) for PO-26-00006
INSERT INTO policy_documents (policy_id, file_name, document_type, size_kb, uploaded_by, uploaded_at)
SELECT id, 'PO2600006 - Policy Schedule.pdf', 'Policy Schedule', 820, 'Dheeraj S Deshmukh', '2026-06-01' FROM policies WHERE policy_number = 'PO-26-00006'
UNION ALL
SELECT id, 'PO2600006 - Tax Invoice.pdf',     'Invoice',         240, 'Dheeraj S Deshmukh', '2026-06-01' FROM policies WHERE policy_number = 'PO-26-00006';

-- Claim documents (Claim workspace -> Documents tab) for the first CLCR
INSERT INTO claim_documents (claim_id, file_name, document_type, size_kb, uploaded_at)
SELECT id, 'Loss Notification & Adjuster Report.pdf', 'Claim Evidence',  1843, '2026-10-14' FROM claims WHERE claim_number LIKE 'CLCR-%' ORDER BY id LIMIT 1;
INSERT INTO claim_documents (claim_id, file_name, document_type, size_kb, uploaded_at)
SELECT id, 'Executed Policy Schedule.pdf',           'Policy Schedule', 2662, '2026-01-01' FROM claims WHERE claim_number LIKE 'CLCR-%' ORDER BY id LIMIT 1;
INSERT INTO claim_documents (claim_id, file_name, document_type, size_kb, uploaded_at)
SELECT id, 'Commercial License Abu Dhabi 2024.pdf',  'Trade License',   2150, '2024-03-12' FROM claims WHERE claim_number LIKE 'CLCR-%' ORDER BY id LIMIT 1;

-- A sample policy complaint (Policy workspace -> Complaints tab)
INSERT INTO policy_complaints (policy_id, ref, subject, status, raised_at)
SELECT id, 'CMP-26-0001', 'Delay in endorsement issuance', 'Open', '2026-07-10' FROM policies WHERE policy_number = 'PO-26-00006';
