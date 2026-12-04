'use strict';
// Password hashing + signed tokens using Node's built-in crypto.
// Password format: pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>
const crypto = require('crypto');

const SECRET_KEY = process.env.SECRET_KEY || 'change-me-in-production';
const TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8 hours
const ITERATIONS = 200000;
const KEYLEN = 32;
const DIGEST = 'sha256';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST);
  return `pbkdf2_sha256$${ITERATIONS}$${salt.toString('hex')}$${dk.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const [algo, iters, saltHex, hashHex] = stored.split('$');
    if (algo !== 'pbkdf2_sha256') return false;
    const dk = crypto.pbkdf2Sync(
      password, Buffer.from(saltHex, 'hex'), parseInt(iters, 10), KEYLEN, DIGEST
    );
    return crypto.timingSafeEqual(dk, Buffer.from(hashHex, 'hex'));
  } catch (_) {
    return false;
  }
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const unb64 = (str) => Buffer.from(str, 'base64url');

function createToken(payload) {
  const body = { ...payload, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS };
  const raw = b64(JSON.stringify(body));
  const sig = crypto.createHmac('sha256', SECRET_KEY).update(raw).digest();
  return `${raw}.${b64(sig)}`;
}

function decodeToken(token) {
  try {
    const [raw, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', SECRET_KEY).update(raw).digest();
    if (!crypto.timingSafeEqual(unb64(sig), expected)) return null;
    const payload = JSON.parse(unb64(raw).toString());
    if ((payload.exp || 0) < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

module.exports = { hashPassword, verifyPassword, createToken, decodeToken };
