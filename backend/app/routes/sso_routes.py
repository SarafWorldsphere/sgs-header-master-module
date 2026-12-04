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
TOKEN_TTL_SECONDS = 60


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


def _mint(subject: str, tenant_id: str) -> str:
    """An HS256 JWT shaped exactly as verifyHeadmasterSsoToken expects."""
    now = int(datetime.now(timezone.utc).timestamp())
    header = _segment({"alg": "HS256", "typ": "JWT"})
    body = _segment({
        "sub": str(subject),
        "role": "Headmaster",
        "tenant_id": str(tenant_id),
        "iss": settings.SYLLABUS_PLANNER_SSO_ISSUER,
        "aud": settings.SYLLABUS_PLANNER_SSO_AUDIENCE,
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
        # The callback requires a jti. It is what lets a replay be recognised
        # later if anyone adds that check; it costs nothing to issue one now.
        "jti": str(uuid.uuid4()),
    })
    signing_input = f"{header}.{body}"
    return f"{signing_input}.{_sign(signing_input, settings.SYLLABUS_PLANNER_JWT_SECRET)}"


@router.post("/sso-token")
def sso_token(
    body: SsoTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
    x_sso_secret: str | None = Header(default=None, alias="X-SSO-Secret"),
):
    """
    Mint a short-lived SSO token for a headmaster the login app has verified.

    Returns {"access_token": "..."} on success. Anything else is a refusal,
    and the login app shows the headmaster a sign-in error rather than
    dropping them on a dashboard with no planner session.
    """
    if not (
        settings.SGS_SSO_SECRET
        and settings.SYLLABUS_PLANNER_JWT_SECRET
        and settings.SYLLABUS_PLANNER_SSO_ISSUER
        and settings.SYLLABUS_PLANNER_SSO_AUDIENCE
    ):
        # 503, not 500: the service is healthy, this deployment has not been
        # given the secrets. The message names no secret and no value.
        raise HTTPException(status_code=503, detail="Headmaster SSO is not configured.")

    # compare_digest, not ==: a plain comparison returns as soon as two bytes
    # differ, and the time it takes leaks how much of the secret was right.
    if not x_sso_secret or not hmac.compare_digest(x_sso_secret, settings.SGS_SSO_SECRET):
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

    # The shared secret proves the caller is the login app. It does not prove
    # this person is a headmaster — that is checked here, against this
    # school's own records, so a compromised login app still cannot invent a
    # headmaster for a school that has none. Row-level security confines the
    # query to the tenant the Host resolved to.
    row = db.execute(
        text("""
            SELECT u.user_id, u.full_name
              FROM public.users_masters u
              JOIN public.role_response r ON r.role_id = u.role_id
             WHERE LOWER(r.role_name) = 'headmaster'
               AND u.is_active = TRUE
               AND u.record_status = 'Active'
               AND (
                    (:email <> '' AND LOWER(u.email_id) = :email)
                 OR (:phone <> '' AND u.mobile_no = :phone)
               )
             LIMIT 1
        """),
        {"email": email, "phone": phone},
    ).mappings().first()

    if not row:
        # Deliberately not "no such headmaster": the caller is the login app,
        # not the person, and the login app only needs to know it got nothing.
        log.info("Headmaster SSO refused: no active headmaster matched for this school")
        raise HTTPException(status_code=404, detail="No matching headmaster.")

    token = _mint(subject=row["user_id"], tenant_id=school.tenant_id)
    return {"access_token": token}
