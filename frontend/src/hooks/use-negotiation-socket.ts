"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NegotiationEvent } from "@/lib/types";

/**
 * connecting    first attempt, nothing received yet
 * live          socket open
 * reconnecting  socket lost, retrying with backoff (REST polling covers the gap)
 * offline       the browser reports no network
 * closed        the server refused the socket for good (signed out, not a member) or the hook is disabled
 */
export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline" | "closed";

const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
/**
 * Close codes after which retrying cannot help. The backend closes with 4000 + the HTTP status it would
 * have answered (4401 signed out, 4403 not a party, 4404 unknown room); 1008 and 1009 are protocol refusals.
 * 4408 and 4429 (timeout, rate limit) are worth another try.
 */
export function isFatalClose(code: number): boolean {
  if (code === 1008 || code === 1009) return true;
  return code >= 4400 && code < 4500 && code !== 4408 && code !== 4429;
}

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  // Half fixed, half jitter, so two tabs do not reconnect in lockstep.
  return Math.round(ceiling / 2 + (ceiling / 2) * random());
}

function socketUrl(negotiationId: string): string {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${window.location.host}/api/v1/ws/negotiations/${encodeURIComponent(negotiationId)}`;
}

function parseEvent(raw: unknown): NegotiationEvent | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof (parsed as { type?: unknown }).type === "string") {
      return parsed as NegotiationEvent;
    }
  } catch {
    // Not JSON: ignore the frame.
  }
  return null;
}

interface Options {
  negotiationId: string;
  /** Keep the socket open only while this is true. */
  enabled: boolean;
  onEvent: (event: NegotiationEvent) => void;
  /** Called every time the socket opens after having been open before, so the caller can refetch what it missed. */
  onReconnect: () => void;
}

export interface NegotiationSocket {
  state: ConnectionState;
  /** Seconds until the next reconnect attempt, null when none is scheduled. */
  retryInSeconds: number | null;
  /** Sends a chat message over the socket. Returns false when the socket is not open. */
  sendMessage: (body: string) => boolean;
  /** Skip the backoff and try now. */
  reconnectNow: () => void;
}

export function useNegotiationSocket({ negotiationId, enabled, onEvent, onReconnect }: Options): NegotiationSocket {
  const [state, setState] = useState<ConnectionState>(enabled ? "connecting" : "closed");
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);

  const socketRef = useRef<WebSocket | null>(null);
  const connectRef = useRef<() => void>(() => {});
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  useEffect(() => {
    onEventRef.current = onEvent;
    onReconnectRef.current = onReconnect;
  }, [onEvent, onReconnect]);

  useEffect(() => {
    if (!enabled) return;

    let disposed = false;
    let attempt = 0;
    let hasBeenOpen = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let pongTimer: ReturnType<typeof setTimeout> | undefined;

    const clearTimers = () => {
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      pongTimer = undefined;
    };

    const scheduleRetry = () => {
      if (disposed) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setState("offline");
        setRetryAt(null);
        return; // the "online" listener reconnects
      }
      const delay = backoffDelay(attempt);
      attempt += 1;
      setState("reconnecting");
      setClock(Date.now());
      setRetryAt(Date.now() + delay);
      retryTimer = setTimeout(connect, delay);
    };

    function connect() {
      if (disposed) return;
      clearTimers();
      socketRef.current?.close();
      setRetryAt(null);
      setState(hasBeenOpen ? "reconnecting" : "connecting");

      let ws: WebSocket;
      try {
        ws = new WebSocket(socketUrl(negotiationId));
      } catch {
        scheduleRetry();
        return;
      }
      socketRef.current = ws;

      ws.onopen = () => {
        if (disposed || socketRef.current !== ws) return;
        attempt = 0;
        setState("live");
        if (hasBeenOpen) onReconnectRef.current();
        hasBeenOpen = true;
        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(JSON.stringify({ type: "ping" }));
          // A half-open connection never answers: drop it and reconnect.
          pongTimer ??= setTimeout(() => ws.close(4000, "pong timeout"), PONG_TIMEOUT_MS);
        }, PING_EVERY_MS);
      };

      ws.onmessage = (frame) => {
        if (disposed || socketRef.current !== ws) return;
        // Any frame proves the connection is alive.
        clearTimeout(pongTimer);
        pongTimer = undefined;
        const event = parseEvent(frame.data);
        if (event && event.type !== "pong") onEventRef.current(event);
      };

      ws.onclose = (close) => {
        if (disposed || socketRef.current !== ws) return;
        socketRef.current = null;
        clearTimers();
        if (isFatalClose(close.code)) {
          setState("closed");
          setRetryAt(null);
          // Ask the API why: a 401 there sends the browser to sign in, a 404 shows the room is gone.
          onReconnectRef.current();
          return;
        }
        scheduleRetry();
      };
      // onerror is always followed by onclose, which does the work.
      ws.onerror = () => {};
    }

    connectRef.current = () => {
      attempt = 0;
      connect();
    };

    const onOnline = () => connectRef.current();
    const onOffline = () => {
      clearTimers();
      const ws = socketRef.current;
      socketRef.current = null;
      ws?.close();
      setState("offline");
      setRetryAt(null);
    };
    const onVisible = () => {
      // Timers are throttled in background tabs; check as soon as the tab is looked at again.
      if (document.visibilityState === "visible" && !socketRef.current && navigator.onLine !== false) {
        connectRef.current();
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);

    connect();

    return () => {
      disposed = true;
      clearTimers();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      connectRef.current = () => {};
      const ws = socketRef.current;
      socketRef.current = null;
      ws?.close(1000, "leaving");
    };
  }, [negotiationId, enabled]);

  // Countdown to the next attempt, for the connection indicator.
  useEffect(() => {
    if (retryAt === null) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  const retryInSeconds = enabled && retryAt !== null ? Math.max(0, Math.ceil((retryAt - clock) / 1000)) : null;

  const sendMessage = useCallback((body: string) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify({ type: "message", body }));
      return true;
    } catch {
      return false;
    }
  }, []);

  const reconnectNow = useCallback(() => connectRef.current(), []);

  // A disabled socket is closed, whatever the last connection left behind.
  return { state: enabled ? state : "closed", retryInSeconds, sendMessage, reconnectNow };
}
