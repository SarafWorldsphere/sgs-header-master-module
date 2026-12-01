import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  allowedPlannerRequest,
  mintPlannerToken,
  verifyDashboardToken,
} from "../lib/plannerProxy.mjs";

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signDashboard(payload, secret) {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode(payload);
  const signature = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

test("valid dashboard token is exchanged for a two-minute Planner token", () => {
  const authSecret = "dashboard-test-secret";
  const plannerSecret = "planner-test-secret";
  const token = signDashboard({
    sub: "HM-100",
    role: "Headmaster",
    tenant_id: "tenant-123",
    exp: Math.floor(Date.now() / 1000) + 300,
  }, authSecret);

  const claims = verifyDashboardToken(token, authSecret);
  assert.deepEqual(claims, { sub: "HM-100", tenantId: "tenant-123", role: "Headmaster" });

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

test("invalid signature, expired token, and wrong role are rejected", () => {
  const authSecret = "dashboard-test-secret";
  const badSignature = signDashboard({
    sub: "HM-100",
    role: "Headmaster",
    tenant_id: "tenant-123",
    exp: Math.floor(Date.now() / 1000) + 300,
  }, "wrong-secret");
  assert.equal(verifyDashboardToken(badSignature, authSecret), null);

  const expired = signDashboard({
    sub: "HM-100",
    role: "Headmaster",
    tenant_id: "tenant-123",
    exp: Math.floor(Date.now() / 1000) - 1,
  }, authSecret);
  assert.equal(verifyDashboardToken(expired, authSecret), null);
  assert.throws(() => mintPlannerToken(
    { sub: "ST-1", role: "Student", tenantId: "tenant-123" },
    "planner-secret"
  ));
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
