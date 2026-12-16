import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const HEADMASTER_SSO_COOKIE_NAME = "headmaster_planner_session";
export const JWT_EXPIRE_SECONDS = Number(process.env.JWT_EXPIRE_SECONDS || 900);
const HEADMASTER_SESSION_ISSUER = "sgs-headmaster";
const HEADMASTER_SESSION_AUDIENCE = "headmaster-dashboard";

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeJson(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}


export function verifyHeadmasterSsoToken(token, secret, issuer, audience) {
  const fail = (reason) => {
    console.error("[SSO VERIFY FAILED]", reason);
    return null;
  };

  if (!token || !secret || !issuer || !audience) {
    return fail("Missing token or configuration");
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return fail("Invalid JWT structure");
  }

  const [headerPart, payloadPart, signaturePart] = parts;

  try {
    const header = decodeJson(headerPart);

    if (header.alg !== "HS256") {
      return fail("Algorithm mismatch");
    }

    const expected = createHmac("sha256", secret)
      .update(`${headerPart}.${payloadPart}`)
      .digest();

    const actual = Buffer.from(signaturePart, "base64url");

    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    ) {
      return fail("Signature mismatch");
    }

    const payload = decodeJson(payloadPart);

    if (!payload || typeof payload !== "object") {
      return fail("Invalid payload");
    }

    const now = Math.floor(Date.now() / 1000);

    const checks = {
      issuer: payload.iss === issuer,
      audience: payload.aud === audience,
      role: payload.role === "Headmaster",
      subject: typeof payload.sub === "string" && !!payload.sub,
      tenant: typeof payload.tenant_id === "string" && !!payload.tenant_id,
      jti: typeof payload.jti === "string" && !!payload.jti,
      issuedAt: Number.isSafeInteger(payload.iat),
      expiresAt: Number.isSafeInteger(payload.exp),
      futureIssued: payload.iat <= now + 30,
      notExpired: payload.exp > now,
      validExpiry: payload.exp > payload.iat,
      maxLifetime: payload.exp - payload.iat <= 120,
    };

    const failed = Object.entries(checks)
      .filter(([, passed]) => !passed)
      .map(([name]) => name);

    if (failed.length > 0) {
      return fail(`Claim checks failed: ${failed.join(", ")}`);
    }

    return {
      sub: payload.sub,
      name: payload.name || payload.full_name || "",
      tenantId: payload.tenant_id,
      role: payload.role,
      issuer: payload.iss,
      audience: payload.aud,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      jti: payload.jti,
    };
  } catch {
    return fail("JWT parsing or verification exception");
  }
}


export function headmasterCookieOptions(basePath, expiresAt) {
  const maxAge = Math.max(
    0,
    Math.min(JWT_EXPIRE_SECONDS, expiresAt - Math.floor(Date.now() / 1000)),
  );
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: basePath || "/",
    maxAge,
  };
}

export function mintHeadmasterSessionToken({ sub, tenantId, name }, secret) {
  if (!sub || !tenantId || !secret) {
    throw new Error("The validated Headmaster identity is incomplete.");
  }
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: String(sub),
    name: String(name || ""),
    full_name: String(name || ""),
    role: "Headmaster",
    tenant_id: String(tenantId),
    iss: HEADMASTER_SESSION_ISSUER,
    aud: HEADMASTER_SESSION_AUDIENCE,
    iat: now,
    exp: now + JWT_EXPIRE_SECONDS,
    jti: randomUUID(),
  };
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const body = encodeJson(payload);
  const signingInput = `${header}.${body}`;
  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

export function verifyHeadmasterSessionToken(token, secret) {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;

  try {
    const header = decodeJson(headerPart);
    if (header.alg !== "HS256") return null;
    const expected = createHmac("sha256", secret)
      .update(`${headerPart}.${payloadPart}`)
      .digest();
    const actual = Buffer.from(signaturePart, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const payload = decodeJson(payloadPart);
    const now = Math.floor(Date.now() / 1000);
    if (
      payload?.iss !== HEADMASTER_SESSION_ISSUER ||
      payload?.aud !== HEADMASTER_SESSION_AUDIENCE ||
      payload?.role !== "Headmaster" ||
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.tenant_id !== "string" ||
      !payload.tenant_id ||
      typeof payload.jti !== "string" ||
      !payload.jti ||
      !Number.isSafeInteger(payload.iat) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.iat > now + 30 ||
      payload.exp <= now ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > JWT_EXPIRE_SECONDS
    ) return null;

    return {
      sub: payload.sub,
      name: payload.name || payload.full_name || "",
      tenantId: payload.tenant_id,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export function mintPlannerToken({ sub, role, tenantId }, secret) {
  const normalizedRole = String(role).trim().toLowerCase();
  let plannerRole;
  if (normalizedRole === "admin" || normalizedRole === "school admin") {
    plannerRole = "School Admin";
  } else if (normalizedRole === "headmaster") {
    plannerRole = "Headmaster";
  } else {
    throw new Error("The authenticated role cannot access the Planner.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    sub: String(sub),
    role: plannerRole,
    tenant_id: String(tenantId),
    iat: now,
    exp: now + JWT_EXPIRE_SECONDS,
  });
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

export function allowedPlannerRequest(pathParts, method, searchParams, body) {
  const path = `/${pathParts.map((part) => decodeURIComponent(part)).join("/")}`;
  if (method === "GET" && path === "/coverage") return true;

  if (method === "GET" && path === "/coverage/detail") {
    const hasRequiredIds = ["class_id", "subject_id", "teacher_id"].every((key) => {
      const value = searchParams.get(key);
      return value !== null && String(value).trim() !== "";
    });
    return hasRequiredIds
      && (!searchParams.has("block_id") || /^\d+$/.test(searchParams.get("block_id")));
  }

  // The Daily Marking entries behind a coverage figure. Read-only; every id is
  // a number except teacher_id, which can be a staff code like "T1002".
  if (method === "GET" && path === "/coverage/log") {
    if (!/^\d+$/.test(searchParams.get("class_id") || "")) return false;
    if (!/^\d+$/.test(searchParams.get("subject_id") || "")) return false;
    if (searchParams.has("plan_id") && !/^\d+$/.test(searchParams.get("plan_id"))) return false;
    if (searchParams.has("teacher_id") && !/^[\w-]{1,50}$/.test(searchParams.get("teacher_id"))) return false;
    return true;
  }

  if (method === "GET" && path === "/coverage/completion") {
    // class_id is required and must be a number: the report is per class, and
    // an unchecked value would reach the planner's query as-is.
    if (!/^\d+$/.test(searchParams.get("class_id") || "")) return false;
    // The optional filters are shape-checked here rather than trusted. A date
    // that is not a date would be rejected by the planner anyway; refusing it
    // at the proxy keeps a malformed value off the wire.
    if (searchParams.has("subject_id")
        && !/^\d+$/.test(searchParams.get("subject_id"))) return false;
    if (searchParams.has("as_of_date")
        && !/^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("as_of_date"))) return false;
    if (searchParams.has("section")
        && !/^[\w .-]{1,20}$/.test(searchParams.get("section"))) return false;
    return true;
  }

  if (method === "GET" && path === "/teacher-alerts") return true;
  if (method === "PATCH" && /^\/teacher-alerts\/\d+$/.test(path)) {
    return body
      && typeof body === "object"
      && ["open", "acknowledged", "closed"].includes(body.status)
      && (body.closed_reason === undefined || typeof body.closed_reason === "string");
  }

  // Daily Marking correction requests: list them, approve or reject one.
  if (method === "GET" && path === "/marking-corrections") {
    return !searchParams.has("status")
      || ["pending", "approved", "rejected"].includes(searchParams.get("status"));
  }
  if (method === "PATCH" && /^\/marking-corrections\/\d+$/.test(path)) {
    return body
      && typeof body === "object"
      && ["approved", "rejected"].includes(body.status)
      && (body.note === undefined || body.note === null
          || (typeof body.note === "string" && body.note.length <= 300));
  }
  return false;
}




