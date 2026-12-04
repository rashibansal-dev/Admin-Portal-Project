"""Password hashing and signed tokens using only the standard library.

Password format stored in the DB:
    pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>
"""
import hashlib
import hmac
import os
import base64
import json
import time

SECRET_KEY = os.getenv("SECRET_KEY", "change-me-in-production")
TOKEN_TTL_SECONDS = 60 * 60 * 8  # 8 hours
_PBKDF2_ITERATIONS = 200_000


# --------------------------------------------------------------------- #
# Passwords
# --------------------------------------------------------------------- #
def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(iters)
        )
        return hmac.compare_digest(dk.hex(), hash_hex)
    except (ValueError, AttributeError):
        return False


# --------------------------------------------------------------------- #
# Tokens (compact signed JSON, no external JWT dependency)
# --------------------------------------------------------------------- #
def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def create_token(payload: dict) -> str:
    body = dict(payload)
    body["exp"] = int(time.time()) + TOKEN_TTL_SECONDS
    raw = _b64(json.dumps(body, separators=(",", ":")).encode())
    sig = hmac.new(SECRET_KEY.encode(), raw.encode(), hashlib.sha256).digest()
    return f"{raw}.{_b64(sig)}"


def decode_token(token: str):
    try:
        raw, sig = token.split(".")
        expected = hmac.new(SECRET_KEY.encode(), raw.encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(_unb64(sig), expected):
            return None
        payload = json.loads(_unb64(raw))
        if payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except (ValueError, AttributeError, json.JSONDecodeError):
        return None
