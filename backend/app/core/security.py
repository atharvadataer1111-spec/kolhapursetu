"""Token, one-time-code and reference generation. All randomness comes from `secrets`."""

import hashlib
import hmac
import secrets

# Crockford base32 without I, L, O, U: unambiguous when read aloud or typed from a screen.
REFERENCE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
REFERENCE_PREFIX = "KS-"


def new_session_token() -> str:
    """256-bit random session token. Only its SHA-256 hash is stored."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(challenge_id: str, code: str) -> str:
    # Salted with the (random) challenge id; codes are short-lived and attempt-limited.
    return hashlib.sha256(f"{challenge_id}:{code}".encode("utf-8")).hexdigest()


def otp_matches(challenge_id: str, code: str, stored_hash: str) -> bool:
    return hmac.compare_digest(hash_otp(challenge_id, code), stored_hash)


def new_complaint_reference() -> str:
    """e.g. KS-7G4KQ-M2X9P: 10 random base32 characters = 50 bits, not guessable or sequential."""
    chars = "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(10))
    return f"{REFERENCE_PREFIX}{chars[:5]}-{chars[5:]}"


def new_idea_reference() -> str:
    """e.g. KSI-7G4KQ-M2X9P (same scheme as complaints, distinct prefix)."""
    chars = "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(10))
    return f"KSI-{chars[:5]}-{chars[5:]}"


def new_civic_reference() -> str:
    """Jan Awaaz community issue, e.g. KSJ-7G4KQ-M2X9P (same scheme, distinct prefix)."""
    chars = "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(10))
    return f"KSJ-{chars[:5]}-{chars[5:]}"


def new_task_reference() -> str:
    """Mayor Command Centre coordination task, e.g. KST-7G4KQ-M2X9P."""
    chars = "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(10))
    return f"KST-{chars[:5]}-{chars[5:]}"


def normalise_reference_query(q: str) -> str:
    """User input -> comparable form: upper case, no spaces/hyphens ("ks-7g4kq m2x9p" -> "KS7G4KQM2X9P")."""
    return "".join(ch for ch in q.upper() if ch.isalnum())
