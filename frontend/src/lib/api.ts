import type { ApiError } from "./types";

export const API_BASE = "/api/v1";
const CSRF_COOKIE = "__Host-dr_csrf";

export class ApiRequestError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError;
}

/** A message that is safe to show to people, whatever was thrown. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (isApiError(error)) return error.message || fallback;
  return fallback;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split("; ")) {
    if (part.startsWith(prefix)) return decodeURIComponent(part.slice(prefix.length));
  }
  return null;
}

/** Pages that work signed out. Everything else sends a 401 to the login flow. */
const PUBLIC_PATTERNS = [/^\/$/, /^\/login$/, /^\/register$/, /^\/projects$/, /^\/projects\/[0-9a-f-]{36}$/i, /^\/freelancers(\/[^/]+)?$/];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function loginUrl(next = "/dashboard"): string {
  return `${API_BASE}/auth/login?mode=login&next=${encodeURIComponent(next)}`;
}

export function registerUrl(next = "/onboarding"): string {
  return `${API_BASE}/auth/login?mode=register&next=${encodeURIComponent(next)}`;
}

let redirecting = false;

function handleUnauthorized(path: string) {
  if (typeof window === "undefined" || redirecting) return;
  // `/me` answering 401 is how we learn that nobody is signed in; the caller decides what to do.
  if (path === "/me" || isPublicPath(window.location.pathname)) return;
  redirecting = true;
  window.location.assign(loginUrl(window.location.pathname + window.location.search));
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

/** Builds `path?a=1&b=2`, leaving out empty values. */
export function withQuery(path: string, params: QueryParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiRequestError(0, "network_error", "We could not reach DealRush. Check your connection and try again.");
  }

  if (response.status === 204 || response.status === 205) return undefined as T;

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const err = (payload as Partial<ApiError> | null)?.error;
    if (response.status === 401) handleUnauthorized(path);
    const retryAfter = response.headers.get("Retry-After");
    const fallback =
      response.status === 429
        ? `Too many requests.${retryAfter ? ` Try again in ${retryAfter} seconds.` : " Try again shortly."}`
        : response.status >= 500
          ? "DealRush is having trouble right now. Please try again."
          : "The request could not be completed.";
    throw new ApiRequestError(response.status, err?.code ?? `http_${response.status}`, err?.message ?? fallback, err?.fields);
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, body),
};
