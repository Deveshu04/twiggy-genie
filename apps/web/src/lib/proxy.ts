import type { NextRequest } from "next/server";

const UPSTREAM_BASE = process.env.API_INTERNAL_URL || "http://127.0.0.1:3001";

async function upstreamBase(): Promise<string> {
  if (!process.env.VERCEL) {
    return UPSTREAM_BASE;
  }
  const { startEmbeddedApi } = await import("@twiggy/server/embedded");
  return startEmbeddedApi();
}

const FORWARDED_HEADERS = [
  "authorization",
  "content-type",
  "accept",
  "x-forwarded-for",
  "last-event-id",
  "mcp-session-id",
  "mcp-protocol-version"
];

export async function proxyToApi(req: NextRequest): Promise<Response> {
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = req.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  try {
    const target = new URL(req.nextUrl.pathname + req.nextUrl.search, await upstreamBase());
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      ...(hasBody ? { body: await req.arrayBuffer() } : {}),
      cache: "no-store",
      signal: req.signal
    });
    const responseHeaders = new Headers(upstream.headers);
    for (const name of ["content-encoding", "content-length", "transfer-encoding", "connection"]) {
      responseHeaders.delete(name);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    if (!req.signal.aborted) {
      console.error("[twiggy-web] API request failed:", error);
    }
    return Response.json(
      { error: { code: "API_UNREACHABLE", message: "Twiggy's server isn't responding. Try again in a moment." } },
      { status: 502 }
    );
  }
}
