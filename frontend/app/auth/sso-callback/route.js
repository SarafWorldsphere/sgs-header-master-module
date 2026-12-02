import { NextResponse } from "next/server";
import {
  HEADMASTER_SSO_COOKIE_NAME,
  headmasterCookieOptions,
  mintHeadmasterSessionToken,
  verifyHeadmasterSsoToken,
} from "@/lib/plannerProxy.mjs";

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
  const response = NextResponse.redirect(
    new URL(`${cookiePath}/dashboard`, request.url),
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
