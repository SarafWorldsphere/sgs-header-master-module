import base64
import hashlib
import hmac
import json
import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from saraswati_tenant.context import current_school

from app.config import settings
from app.database import get_db


COOKIE_NAME = "headmaster_planner_session"
EXPECTED_ISSUER = "sgs-headmaster"
EXPECTED_AUDIENCE = "headmaster-dashboard"
MAX_TTL_SECONDS = 900


def _decode_segment(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _unauthorized():
    raise HTTPException(
        status_code=401,
        detail="Invalid or expired Headmaster session",
    )


def _verify_token(token: str) -> dict:
    secret = settings.AUTH_SECRET
    if not secret:
        raise HTTPException(
            status_code=503,
            detail="Headmaster authentication is not configured",
        )

    try:
        parts = token.split(".")
        if len(parts) != 3:
            _unauthorized()

        header = json.loads(_decode_segment(parts[0]))
        payload = json.loads(_decode_segment(parts[1]))

        if header.get("alg") != "HS256":
            _unauthorized()

        signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
        expected_signature = hmac.new(
            secret.encode("utf-8"),
            signing_input,
            hashlib.sha256,
        ).digest()

        actual_signature = _decode_segment(parts[2])

        if not hmac.compare_digest(expected_signature, actual_signature):
            _unauthorized()

        now = int(time.time())
        issued_at = payload.get("iat")
        expires_at = payload.get("exp")

        if (
            payload.get("iss") != EXPECTED_ISSUER
            or payload.get("aud") != EXPECTED_AUDIENCE
            or payload.get("role") != "Headmaster"
            or not isinstance(payload.get("sub"), str)
            or not payload["sub"].strip()
            or not isinstance(payload.get("tenant_id"), str)
            or not payload["tenant_id"].strip()
            or not isinstance(payload.get("jti"), str)
            or not payload["jti"].strip()
            or type(issued_at) is not int
            or type(expires_at) is not int
            or issued_at > now + 30
            or expires_at <= now
            or expires_at <= issued_at
            or expires_at - issued_at > MAX_TTL_SECONDS
        ):
            _unauthorized()

        return payload

    except HTTPException:
        raise
    except Exception:
        _unauthorized()


def require_headmaster_session(
    request: Request,
    db: Session = Depends(get_db),
):
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        _unauthorized()

    claims = _verify_token(token)

    try:
        school = current_school()
        current_tenant_id = str(school.tenant_id)
    except Exception:
        _unauthorized()

    if claims["tenant_id"] != current_tenant_id:
        _unauthorized()

    user = db.execute(
        text("""
            SELECT user_id
            FROM public.users_masters
            WHERE CAST(user_id AS TEXT) = :user_id
              AND CAST(tenant_id AS TEXT) = :tenant_id
              AND LOWER(TRIM(COALESCE(role, ''))) = 'headmaster'
              AND is_active = TRUE
              AND (record_status IS NULL OR record_status = 'Active')
            LIMIT 1
        """),
        {
            "user_id": claims["sub"],
            "tenant_id": current_tenant_id,
        },
    ).first()

    if not user:
        _unauthorized()

    return {
        "user_id": claims["sub"],
        "tenant_id": current_tenant_id,
        "role": "Headmaster",
    }
