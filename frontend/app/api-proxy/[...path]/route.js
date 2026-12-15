import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";

const apiBaseUrl = process.env.HEADMASTER_API_INTERNAL_URL?.replace(/\/+$/, "");
const forwardedHeaders = [
  "accept",
  "authorization",
  "content-type",
  "x-school-slug",
  "x-tenant-id",
];

export const dynamic = "force-dynamic";

function sendUpstream(url, method, headers, body, signal) {
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    const upstreamRequest = request(
      url,
      {
        method,
        headers: Object.fromEntries(headers),
        signal,
      },
      resolve
    );

    upstreamRequest.once("error", reject);
    upstreamRequest.end(body);
  });
}

async function proxyRequest(request, { params }) {
  if (!apiBaseUrl) {
    throw new Error("NEXT_PUBLIC_API_BASE_URL is not configured.");
  }

  const { path } = await params;
  const upstreamUrl = new URL(
    `${apiBaseUrl}/${path.map(encodeURIComponent).join("/")}`
  );
  upstreamUrl.search = new URL(request.url).search;

  const headers = new Headers();
    const cookieHeader = request.headers.get("cookie") || "";
  const headmasterSessionCookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) =>
      part.startsWith("headmaster_planner_session=")
    );

  if (headmasterSessionCookie) {
    headers.set("cookie", headmasterSessionCookie);
  }
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const forwardedHost =
    process.env.HEADMASTER_TENANT_HOST ||
    request.headers.get("host");
  const forwardedHostname = forwardedHost
    ? new URL(`http://${forwardedHost.split(",")[0].trim()}`).hostname.toLowerCase()
    : null;
  if (forwardedHost) {
    headers.set("host", forwardedHost.split(",")[0].trim());
  }

  const method = request.method.toUpperCase();
  let upstreamMethod = method;
  let body =
    method === "GET" || method === "HEAD"
      ? undefined
      : Buffer.from(await request.arrayBuffer());

  let upstream;
  for (let redirectCount = 0; redirectCount <= 20; redirectCount += 1) {
    upstream = await sendUpstream(
      upstreamUrl,
      upstreamMethod,
      headers,
      body,
      request.signal
    );

    const status = upstream.statusCode || 502;
    const location = upstream.headers.location;
    if (![301, 302, 303, 307, 308].includes(status) || !location) break;
    if (redirectCount === 20) {
      upstream.resume();
      throw new Error("The API exceeded the redirect limit.");
    }

    const nextUrl = new URL(location, upstreamUrl);
    if (
      forwardedHostname &&
      nextUrl.hostname.toLowerCase() === forwardedHostname
    ) {
      nextUrl.protocol = upstreamUrl.protocol;
      nextUrl.host = upstreamUrl.host;
    }

    upstream.resume();
    if (nextUrl.origin !== upstreamUrl.origin) {
      headers.delete("authorization");
      headers.delete("x-school-slug");
      headers.delete("x-tenant-id");
      headers.set("host", nextUrl.host);
    }

    if (
      status === 303 ||
      ((status === 301 || status === 302) &&
        upstreamMethod !== "GET" &&
        upstreamMethod !== "HEAD")
    ) {
      upstreamMethod = "GET";
      body = undefined;
      headers.delete("content-type");
    }
    upstreamUrl.href = nextUrl.href;
  }

  const responseHeaders = new Headers();
  for (const name of ["content-type", "cache-control", "content-disposition"]) {
    const value = upstream.headers[name];
    if (value) {
      responseHeaders.set(name, Array.isArray(value) ? value.join(", ") : value);
    }
  }

  const responseBody =
    [204, 205, 304].includes(upstream.statusCode) ||
    upstreamMethod === "HEAD"
    ? null
    : Readable.toWeb(upstream);

  return new Response(responseBody, {
    status: upstream.statusCode || 502,
    headers: responseHeaders,
  });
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
