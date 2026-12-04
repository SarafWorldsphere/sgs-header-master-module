import { NextResponse } from "next/server";
import {
  HEADMASTER_SSO_COOKIE_NAME,
  headmasterCookieOptions,
  mintHeadmasterSessionToken,
  verifyHeadmasterSsoToken,
} from "@/lib/plannerProxy.mjs";

/**
 * The address the browser actually used, not the one this process was reached on.
 *
 * Behind nginx `request.url` is the internal origin — http://localhost:4104 —
 * so a redirect built from it sent the headmaster to localhost immediately
 * after a successful sign-in. The sign-in had worked; only the destination
 * was wrong, which made it look like SSO had failed.
 *
 * x-forwarded-host and x-forwarded-proto are what the proxy sets. The plain
 * Host header is the fallback, and it is the same header the tenant is
 * already resolved from, so if it were missing nothing on this request would
 * work anyway. A comma-separated list means several proxies; the first entry
 * is the one the browser used.
 */
function publicOrigin(request) {
  const pick = (value) => (value || "").split(",")[0].trim();
  const host = pick(request.headers.get("x-forwarded-host"))
    || pick(request.headers.get("host"));
  if (!host) return null;
  // Default to https: this app is only reached over TLS in every deployment
  // that has a proxy in front of it, and a redirect that downgrades to http
  // would drop a Secure cookie.
  const proto = pick(request.headers.get("x-forwarded-proto")) || "https";
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

function allowedLoginOrigins() {
  return (process.env.HEADMASTER_SSO_LOGIN_ORIGINS || "")
    .split(",")
    .map((value) => {
      try {
        return new URL(value.trim()).origin;
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

function errorResponse(message, status) {
  return Response.json(
    { error: message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}

export async function POST(request) {
  const authSecret = process.env.AUTH_SECRET;
  const secret = process.env.SYLLABUS_PLANNER_JWT_SECRET;
  const issuer = process.env.SYLLABUS_PLANNER_SSO_ISSUER;
  const audience = process.env.SYLLABUS_PLANNER_SSO_AUDIENCE;
  const origins = allowedLoginOrigins();

  if (
    !authSecret ||
    !secret ||
    authSecret === secret ||
    !issuer ||
    !audience ||
    origins.length === 0
  ) {
    return errorResponse("Headmaster SSO is not configured.", 503);
  }

  const origin = request.headers.get("origin");
  let normalizedOrigin = "";
  try {
    normalizedOrigin = origin ? new URL(origin).origin : "";
  } catch {
    return errorResponse("Invalid sign-in origin.", 403);
  }
  if (!normalizedOrigin || !origins.includes(normalizedOrigin)) {
    return errorResponse("Sign-in origin is not allowed.", 403);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 8192) {
    return errorResponse("Sign-in request is too large.", 413);
  }
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return errorResponse("Invalid sign-in request.", 415);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return errorResponse("Invalid sign-in request.", 400);
  }
  const token = form.get("access_token");
  if (typeof token !== "string") {
    return errorResponse("Sign-in token is missing.", 400);
  }

  const claims = verifyHeadmasterSsoToken(token, secret, issuer, audience);
  if (!claims) return errorResponse("Invalid or expired sign-in token.", 401);

  const sessionToken = mintHeadmasterSessionToken(claims, authSecret);
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/headmaster";
  const cookiePath = basePath.replace(/\/+$/, "") || "/";
  // The browser's own origin, falling back to request.url only if no host
  // header reached us at all — which cannot happen on a request that got
  // this far, since the tenant was resolved from that same header.
  const response = NextResponse.redirect(
    new URL(`${cookiePath}/dashboard`, publicOrigin(request) || request.url),
    303,
  );
  response.cookies.set(
    HEADMASTER_SSO_COOKIE_NAME,
    sessionToken,
    headmasterCookieOptions(
      cookiePath,
      Math.floor(Date.now() / 1000) + 900,
    ),
  );
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
