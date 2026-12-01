import { createHmac, timingSafeEqual } from "node:crypto";

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeJson(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

export function verifyDashboardToken(token, secret) {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerPart, payloadPart, signaturePart] = parts;
  const signingInput = `${headerPart}.${payloadPart}`;
  try {
    const header = decodeJson(headerPart);
    if (header.alg !== "HS256") return null;

    const expected = createHmac("sha256", secret).update(signingInput).digest();
    const actual = Buffer.from(signaturePart, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }

    const payload = decodeJson(payloadPart);
    if (!payload || typeof payload !== "object") return null;
    if (payload.exp !== undefined) {
      const exp = Number(payload.exp);
      if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return null;
    }

    const sub = payload.sub ?? payload.userId ?? payload.user_id;
    const tenantId = payload.tenant_id ?? payload.tenantId;
    const role = payload.role ?? payload.role_name;
    if (!sub || !tenantId || !role) return null;

    return {
      sub: String(sub),
      tenantId: String(tenantId),
      role: String(role),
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
    exp: now + 120,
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

  if (method === "GET" && path === "/teacher-alerts") return true;
  if (method === "PATCH" && /^\/teacher-alerts\/\d+$/.test(path)) {
    return body
      && typeof body === "object"
      && ["open", "acknowledged", "closed"].includes(body.status)
      && (body.closed_reason === undefined || typeof body.closed_reason === "string");
  }
  return false;
}
