import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  HEADMASTER_SESSION_TTL_SECONDS,
  HEADMASTER_SSO_COOKIE_NAME,
  allowedPlannerRequest,
  headmasterCookieOptions,
  mintHeadmasterSessionToken,
  mintPlannerToken,
  verifyHeadmasterSessionToken,
} from "@/lib/plannerProxy.mjs";

export const dynamic = "force-dynamic";

function jsonError(error, status) {
  return Response.json({ error }, { status });
}

function firstForwardedHeader(request) {
  const host = process.env.HEADMASTER_TENANT_HOST || request.headers.get("host");
  return host ? host.split(",")[0].trim() : "";
}

function sendUpstream(url, method, headers, body, signal) {
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const upstreamRequest = request(url, { method, headers, signal }, resolve);
    upstreamRequest.once("error", reject);
    upstreamRequest.end(body);
  });
}

export async function proxyRequest(request, context) {
  const authSecret = process.env.AUTH_SECRET;
  const plannerUrl = process.env.SYLLABUS_PLANNER_API_URL?.replace(/\/+$/, "");
  const plannerSecret = process.env.SYLLABUS_PLANNER_JWT_SECRET;

  if (!authSecret || !plannerUrl || !plannerSecret || authSecret === plannerSecret) {
    return jsonError("Planner integration is not configured.", 503);
  }

  const { path } = await context.params;
  const requestUrl = new URL(request.url);
  const method = request.method.toUpperCase();
  let requestBody;
  let body;
  if (method !== "GET" && method !== "HEAD") {
    try {
      const rawBody = await request.text();
      requestBody = JSON.parse(rawBody);
      body = Buffer.from(rawBody);
    } catch {
      return jsonError("The Planner request body is invalid.", 400);
    }
  }
  if (!allowedPlannerRequest(path, method, requestUrl.searchParams, requestBody)) {
    return jsonError("Planner operation not found.", 404);
  }

  const sessionToken = request.cookies.get(HEADMASTER_SSO_COOKIE_NAME)?.value;
  const claims = verifyHeadmasterSessionToken(sessionToken, authSecret);
  if (!claims) return jsonError("Invalid or expired dashboard token.", 401);

  let plannerToken;
  try {
    plannerToken = mintPlannerToken(claims, plannerSecret);
  } catch (error) {
    return jsonError(error.message, 403);
  }

  const forwardedHost = firstForwardedHeader(request);
  if (!forwardedHost) return jsonError("Tenant host header is missing.", 400);

  const upstreamPath = `/api/v1/${path.map(encodeURIComponent).join("/")}`;
  const upstreamUrl = new URL(upstreamPath, plannerUrl);
  upstreamUrl.search = requestUrl.search;
  if (method === "GET" || method === "HEAD") body = undefined;

  const headers = {
    accept: "application/json",
    authorization: `Bearer ${plannerToken}`,
    host: forwardedHost,
    "x-forwarded-host": forwardedHost,
  };
  if (body) {
    if (body.length > 1_000_000) return jsonError("Planner request body is too large.", 413);
    headers["content-type"] = "application/json";
  }

  let upstream;
  try {
    upstream = await sendUpstream(upstreamUrl, method, headers, body, request.signal);
  } catch (error) {
    if (error?.name === "AbortError") return jsonError("Planner request was cancelled.", 502);
    return jsonError("Cannot reach the Planner service.", 502);
  }

  const status = upstream.statusCode || 502;
  if ([301, 302, 303, 307, 308].includes(status)) {
    upstream.resume();
    return jsonError("Planner service redirect is not allowed.", 502);
  }

  const chunks = [];
  for await (const chunk of upstream) chunks.push(chunk);
  const responseBody = Buffer.concat(chunks);

  if (status >= 500) return jsonError("Planner service is unavailable.", 502);
  if (status === 401 || status === 403) {
    return jsonError("Planner rejected the authenticated session.", 502);
  }
  if (status === 404) return jsonError("Planner resource was not found.", 404);
  if (status === 409) return jsonError("The resource changed. Refresh and try again.", 409);
  if (status === 422) return jsonError("The Planner request is invalid.", 400);

  const responseHeaders = new Headers();
  const contentType = upstream.headers["content-type"];
  if (contentType) {
    responseHeaders.set("content-type", Array.isArray(contentType) ? contentType.join(", ") : contentType);
  }

  // Slide the session forward on every authorised call.
  //
  // The cookie is minted once, at the SSO callback, and lives 15 minutes.
  // Nothing renewed it, so a headmaster reading the dashboard was signed out
  // of every planner-backed screen a quarter of an hour after arriving —
  // Syllabus Coverage and this report alike — while the dashboard itself
  // still showed them as signed in, because that is a different token.
  //
  // Renewing here keeps the short lifetime, which is the point of it: the
  // token still dies 15 minutes after the LAST call, so an abandoned tab
  // expires exactly as before. It is idle time that ends a session now,
  // rather than elapsed time.
  //
  // Only after a verified session and a non-error upstream reply. A failed
  // call must not extend anything.
  try {
    const renewed = mintHeadmasterSessionToken(
      { sub: claims.sub, tenantId: claims.tenantId },
      authSecret,
    );
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/headmaster";
    const response = new Response(responseBody, { status, headers: responseHeaders });
    const options = headmasterCookieOptions(
      basePath.replace(/\/+$/, "") || "/",
      Math.floor(Date.now() / 1000) + HEADMASTER_SESSION_TTL_SECONDS,
    );
    response.headers.append(
      "set-cookie",
      `${HEADMASTER_SSO_COOKIE_NAME}=${renewed}; Path=${options.path}; Max-Age=${options.maxAge}`
      + `; HttpOnly; SameSite=Lax${options.secure ? "; Secure" : ""}`,
    );
    return response;
  } catch {
    // Renewal is a convenience. If it fails the caller still gets its data,
    // and the session expires on its original schedule.
    return new Response(responseBody, { status, headers: responseHeaders });
  }
}

export {
  proxyRequest as DELETE,
  proxyRequest as GET,
  proxyRequest as HEAD,
  proxyRequest as OPTIONS,
  proxyRequest as PATCH,
  proxyRequest as POST,
  proxyRequest as PUT,
};
