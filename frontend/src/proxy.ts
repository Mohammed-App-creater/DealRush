import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "__Host-dr_session";

/** Only a well-formed host[:port] from the request is ever echoed back. */
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/** Signed-out pages. Everything else needs a session cookie to get past this proxy. */
const PUBLIC = [/^\/$/, /^\/login$/, /^\/register$/, /^\/projects$/, /^\/projects\/[0-9a-f-]{36}$/i, /^\/freelancers(\/[^/]+)?$/];

function contentSecurityPolicy(nonce: string, request: NextRequest): string {
  const dev = process.env.NODE_ENV === "development";
  // The negotiation room opens a WebSocket to this same host. `'self'` covers wss in current
  // browsers; the explicit source keeps older ones working. Only a well-formed host is echoed.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const ws = HOST_PATTERN.test(host) ? ` wss://${host}${dev ? ` ws://${host}` : ""}` : "";
  return [
    "default-src 'self'",
    // No 'unsafe-inline': scripts run only with this request's nonce (or when loaded by one that has it).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by the UI primitives (positioning) and the charts.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self'${ws}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Convenience only: no session cookie means nobody is signed in, so skip rendering the app
  // frame and go to the sign-in page. A forged cookie gets nothing: the API validates sessions.
  if (!PUBLIC.some((pattern) => pattern.test(pathname)) && !request.cookies.has(SESSION_COOKIE)) {
    // Next.js wants an absolute URL. Build it from what Nginx forwarded, not from the container's own address.
    const target = `/login?next=${encodeURIComponent(pathname + search)}`;
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
    const proto = request.headers.get("x-forwarded-proto") === "http" ? "http" : request.headers.get("x-forwarded-proto") === "https" ? "https" : request.nextUrl.protocol.replace(":", "");
    const origin = HOST_PATTERN.test(host) ? `${proto}://${host}` : request.nextUrl.origin;
    // A host that passes the pattern can still be unusable (a port above 65535, say). Never let that throw.
    let destination: URL;
    try {
      destination = new URL(target, origin);
    } catch {
      destination = new URL(target, request.nextUrl);
    }
    return NextResponse.redirect(destination);
  }

  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64");
  const csp = contentSecurityPolicy(nonce, request);

  // Next.js reads the nonce from the request's CSP header and puts it on every script it emits.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "DENY");
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the API (Nginx sends it to the backend), not build assets or files.
      source: "/((?!api/|auth/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|txt|woff2)$).*)",
    },
  ],
};
