import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  allowedPlannerRequest,
  headmasterCookieOptions,
  mintHeadmasterSessionToken,
  mintPlannerToken,
  verifyHeadmasterSsoToken,
  verifyHeadmasterSessionToken,
} from "../lib/plannerProxy.mjs";

const plannerSecret = "planner-test-secret";
const issuer = "planner.test";
const audience = "headmaster.test";

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signToken(payload, secret = plannerSecret) {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode(payload);
  const signature = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

function validPayload(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: "HM-100",
    role: "Headmaster",
    tenant_id: "tenant-123",
    iss: issuer,
    aud: audience,
    iat: now,
    exp: now + 120,
    jti: "jti-123",
    ...overrides,
  };
}

test("valid Planner SSO token is exchanged for a two-minute Planner API token", () => {
  const claims = verifyHeadmasterSsoToken(
    signToken(validPayload()),
    plannerSecret,
    issuer,
    audience,
  );
  assert.equal(claims.sub, "HM-100");
  assert.equal(claims.tenantId, "tenant-123");
  assert.equal(claims.role, "Headmaster");

  const plannerToken = mintPlannerToken(claims, plannerSecret);
  const [header, payloadPart, signature] = plannerToken.split(".");
  assert.equal(JSON.parse(Buffer.from(header, "base64url")).alg, "HS256");
  const payload = JSON.parse(Buffer.from(payloadPart, "base64url"));
  assert.equal(payload.sub, "HM-100");
  assert.equal(payload.role, "Headmaster");
  assert.equal(payload.tenant_id, "tenant-123");
  assert.equal(payload.exp - payload.iat, 120);

  const expected = createHmac("sha256", plannerSecret)
    .update(`${header}.${payloadPart}`)
    .digest("base64url");
  assert.equal(signature, expected);
});

test("invalid signature, expiration, issuer, audience, role, and claims are rejected", () => {
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload(), "wrong-secret"), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ exp: Math.floor(Date.now() / 1000) - 1 })), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ iss: "wrong-issuer" })), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ aud: "wrong-audience" })), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ role: "School Admin" })), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ tenant_id: undefined })), plannerSecret, issuer, audience),
    null,
  );
  assert.equal(
    verifyHeadmasterSsoToken(signToken(validPayload({ jti: "" })), plannerSecret, issuer, audience),
    null,
  );
  assert.throws(() => mintPlannerToken(
    { sub: "ST-1", role: "Student", tenantId: "tenant-123" },
    "planner-secret"
  ));
});

test("session cookie is Secure, HttpOnly, SameSite=Lax, and scoped to the dashboard", () => {
  const options = headmasterCookieOptions("/headmaster", Math.floor(Date.now() / 1000) + 900);
  assert.equal(options.httpOnly, true);
  assert.equal(options.secure, true);
  assert.equal(options.sameSite, "lax");
  assert.equal(options.path, "/headmaster");
  assert.ok(options.maxAge > 0 && options.maxAge <= 900);
});

test("validated Planner claims become a short-lived local Headmaster session", () => {
  const plannerClaims = verifyHeadmasterSsoToken(
    signToken(validPayload()),
    plannerSecret,
    issuer,
    audience,
  );
  const sessionSecret = "headmaster-session-secret";
  const sessionToken = mintHeadmasterSessionToken(plannerClaims, sessionSecret);

  assert.deepEqual(verifyHeadmasterSessionToken(sessionToken, sessionSecret), {
    sub: "HM-100",
    tenantId: "tenant-123",
    role: "Headmaster",
  });
  assert.equal(verifyHeadmasterSessionToken(sessionToken, "wrong-secret"), null);
});

test("allowlist permits only Coverage and Teacher Alerts operations", () => {
  const detailParams = new URLSearchParams("class_id=8&subject_id=4&teacher_id=T-1");
  assert.equal(allowedPlannerRequest(["coverage"], "GET", new URLSearchParams()), true);
  assert.equal(allowedPlannerRequest(["coverage", "detail"], "GET", detailParams), true);
  assert.equal(allowedPlannerRequest(["teacher-alerts"], "GET", new URLSearchParams()), true);
  assert.equal(allowedPlannerRequest(["teacher-alerts", "12"], "PATCH", new URLSearchParams(), { status: "acknowledged" }), true);
  assert.equal(allowedPlannerRequest(["teacher-alerts", "12"], "PATCH", new URLSearchParams(), { status: "closed", closed_reason: "Follow-up complete" }), true);
  assert.equal(allowedPlannerRequest(["teacher-alerts", "12"], "PATCH", new URLSearchParams(), { status: "invalid" }), false);
  assert.equal(allowedPlannerRequest(["teaching-log"], "POST", new URLSearchParams()), false);
  assert.equal(allowedPlannerRequest(["coverage", "detail"], "GET", new URLSearchParams()), false);
});
