'use strict';
require('dotenv').config();
const { Pool } = require('pg');

// Reads discrete PG* settings from .env — avoids URL-encoding issues
// when the password contains special characters (e.g. '@').
const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || 'postgres',
  database: process.env.PGDATABASE || 'endorsements_db',
  max: 10,
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
