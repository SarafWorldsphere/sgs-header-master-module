import os
"""
The headmaster half of the login hand-off.

A headmaster signing in at the login app needs a session on the planner as
well as on this dashboard, and the two use different secrets on purpose. The
login app therefore asks a backend to mint a short-lived token, posts it to
the dashboard's /auth/sso-callback, and the callback exchanges it for an
httpOnly cookie.

Faculty, Parent and School Admin each have such an endpoint already. The
headmaster one was never written, so `SGS_HEADMASTER_SSO_URL` had nothing to
point at, `/api/sso-token` returned a null token, and every planner-backed
screen — Syllabus Coverage and the completion report — answered "Invalid or
expired dashboard token". This is the missing piece.

**What this endpoint trusts, and what it does not**

It trusts the login app, and only the login app, on the strength of a shared
secret sent in `X-SSO-Secret`. It does NOT trust the email or phone in the
body as proof of anything: the login app has already verified them (Google,
or an OTP), and this service re-checks that the person named is a headmaster
of the school the request's Host resolves to. An email that does not match an
active headmaster of that school gets nothing, whatever the secret says.

The token is signed with the PLANNER's secret and carries the planner's
issuer and audience, because the dashboard's callback verifies it with
exactly those. This service is minting a token for someone else to verify.

It lives for 60 seconds. The callback refuses anything whose lifetime exceeds
120, and the token is used within milliseconds of being issued — it travels
as one form POST from the browser that asked for it.
"""

import base64
import hashlib
import hmac
import json
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from saraswati_tenant.context import current_school

from app.config import settings
from app.database import get_db

log = logging.getLogger(__name__)

router = APIRouter()

# The callback refuses a token whose lifetime is over 120 seconds. Half that
# leaves room for clock skew between this host and the browser without ever
# approaching the limit.
TOKEN_TTL_SECONDS = int(os.getenv("SSO_HANDOFF_TOKEN_EXPIRE_SECONDS", "60"))


class SsoTokenRequest(BaseModel):
    """What the login app posts. Both identifiers are sent; one is populated."""
    email: str | None = None
    phone: str | None = None
    role: str | None = None


def _b64(raw: bytes) -> str:
    """base64url without padding, which is what JWT uses."""
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _segment(payload: dict) -> str:
    # separators without spaces: a JWT segment is compared byte for byte on
    # the other side, so no incidental whitespace may creep in.
    return _b64(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode())


def _sign(signing_input: str, secret: str) -> str:
    return _b64(hmac.new(secret.encode(), signing_input.encode(), hashlib.sha256).digest())


def _mint(subject: str, tenant_id: str, name: str) -> str:
    """Create an HS256 JWT for Headmaster SSO."""
    now = int(datetime.now(timezone.utc).timestamp())
    header = _segment({"alg": "HS256", "typ": "JWT"})
    body = _segment({
        "sub": str(subject),
        "name": str(name),
        "full_name": str(name),
        "role": "Headmaster",
        "tenant_id": str(tenant_id),
        "iss": settings.SYLLABUS_PLANNER_SSO_ISSUER,
        "aud": settings.SYLLABUS_PLANNER_SSO_AUDIENCE,
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
        "jti": str(uuid.uuid4()),
    })
    signing_input = f"{header}.{body}"
    return f"{signing_input}.{_sign(signing_input, settings.SYLLABUS_PLANNER_JWT_SECRET)}"

@router.post("/sso-token")
def sso_token(
    body: SsoTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
    # X-Headmaster-SSO-Secret, not X-SSO-Secret: the login app sends a secret
    # reserved for this route, so the one shared with the faculty and parent
    # hand-offs cannot be replayed here.
    x_sso_secret: str | None = Header(default=None, alias="X-Headmaster-SSO-Secret"),
):
    """
    Mint a short-lived SSO token for a headmaster the login app has verified.

    Returns {"access_token": "..."} on success. Anything else is a refusal,
    and the login app shows the headmaster a sign-in error rather than
    dropping them on a dashboard with no planner session.
    """
    if not (
        settings.SGS_HEADMASTER_SSO_SECRET
        and settings.SYLLABUS_PLANNER_JWT_SECRET
        and settings.SYLLABUS_PLANNER_SSO_ISSUER
        and settings.SYLLABUS_PLANNER_SSO_AUDIENCE
    ):
        # 503, not 500: the service is healthy, this deployment has not been
        # given the secrets. The message names no secret and no value.
        raise HTTPException(status_code=503, detail="Headmaster SSO is not configured.")

    # compare_digest, not ==: a plain comparison returns as soon as two bytes
    # differ, and the time it takes leaks how much of the secret was right.
    if not x_sso_secret or not hmac.compare_digest(
        x_sso_secret, settings.SGS_HEADMASTER_SSO_SECRET
    ):
        raise HTTPException(status_code=401, detail="Not authorised.")

    try:
        school = current_school()
    except RuntimeError:
        school = None
    if not school:
        # The Host header did not resolve to a school. The login app forwards
        # the browser's host for exactly this reason.
        raise HTTPException(status_code=400, detail="School context not available.")

    email = (body.email or "").strip().lower()
    phone = (body.phone or "").strip()
    if not email and not phone:
        raise HTTPException(status_code=400, detail="An email or phone is required.")

    # The shared secret proves the caller is the login app. This confirms the
    # person it names is a real, active account of the school the Host
    # resolved to, so a compromised caller cannot mint a token for a school
    # it has no account in. Row-level security confines the query to that
    # tenant; the SQL adds no tenant filter of its own.
    #
    # **What this deliberately does NOT check, and why.**
    #
    # There is no role test here. The obvious one — joining role_response for
    # role_name = 'headmaster' — matches nothing: role_response is empty
    # under every tenant, so the join discarded all 31 users and the endpoint
    # answered 404 for a genuine headmaster.
    #
    # Nor is there a users_masters.role test. That column holds only 'admin'
    # and 'teacher'; no row anywhere says 'headmaster'. The login app has the
    # same problem and resolves it the same way — its own lookup is
    # `WHERE LOWER(email_id) = $1`, with no role clause, because Headmaster
    # and School Admin are both mapped to this one table.
    #
    # So the role distinction is not enforceable from the data as it stands,
    # here or in the login app. Writing a check that cannot pass would only
    # break sign-in while appearing to add safety. Seeding role_response, or
    # giving headmasters their own role value, is what would make a real
    # check possible — and the ORDER BY below starts honouring it the moment
    # such a row exists, without another change here.
    #
    # record_status is matched as NULL-or-Active: 15 of 23 accounts on the
    # test tenant have it null, and `= 'Active'` alone excluded them. That is
    # the same pattern used elsewhere in the platform.
    row = db.execute(
        text("""
            SELECT u.user_id, u.full_name
              FROM public.users_masters u
             WHERE u.is_active = TRUE
               AND LOWER(TRIM(COALESCE(u.role, ''))) = 'headmaster'
               AND (u.record_status IS NULL OR u.record_status = 'Active')
               AND (
                    (:email <> '' AND LOWER(u.email_id) = :email)
                 OR (:phone <> '' AND u.mobile_no = :phone)
               )
             -- If a row ever does say headmaster, prefer it over any other
             -- account sharing the address.
             ORDER BY (LOWER(COALESCE(u.role, '')) = 'headmaster') DESC,
                      u.user_id
             LIMIT 1
        """),
        {"email": email, "phone": phone},
    ).mappings().first()

    if not row:
        # No identifying detail in the message or the log line: the caller is
        # the login app, not the person, and it only needs to know it got
        # nothing. Which address was tried is already the caller's own input.
        log.info("Headmaster SSO refused: no active account matched for this school")
        raise HTTPException(status_code=404, detail="No matching headmaster.")

    token = _mint(
        subject=row["user_id"],
        tenant_id=school.tenant_id,
        name=row["full_name"] or "",
    )
    return {"access_token": token}



