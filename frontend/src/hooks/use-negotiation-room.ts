"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { NegotiationDetail, NegotiationEvent, NegotiationMessage, Offer } from "@/lib/types";
import { useNegotiationSocket } from "./use-negotiation-socket";

export const negotiationKeys = {
  all: ["negotiations"] as const,
  list: (status: string, page: number) => ["negotiations", "list", status, page] as const,
  detail: (id: string) => ["negotiations", "detail", id] as const,
};

/** A chat message typed here that the server has not confirmed yet. */
export interface PendingMessage {
  tempId: string;
  body: string;
  createdAt: string;
  state: "sending" | "failed";
  /** Ids already in the thread when this was sent, so an older identical message is never mistaken for its echo. */
  seenIds: ReadonlySet<string>;
}

export interface OfferInput {
  amount: number;
  delivery_days: number;
  note: string;
  is_final: boolean;
}

const EMPTY_IDS: string[] = [];
const POLL_WHEN_DISCONNECTED_MS = 5_000;
const ECHO_TIMEOUT_MS = 6_000;

function byCreatedAt<T extends { created_at: string; id: string }>(a: T, b: T): number {
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

/** Insert or replace by id, keep oldest first. The same event arriving twice changes nothing. */
export function upsertById<T extends { created_at: string; id: string }>(list: readonly T[], item: T): T[] {
  const index = list.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...list, item].sort(byCreatedAt);
  const next = list.slice();
  next[index] = item;
  return next;
}

export function applyMessage(detail: NegotiationDetail, message: NegotiationMessage): NegotiationDetail {
  const messages = upsertById(detail.messages, message);
  return { ...detail, messages, last_message: messages[messages.length - 1] ?? null };
}

export function applyOffer(detail: NegotiationDetail, offer: Offer): NegotiationDetail {
  let offers = upsertById(detail.offers, offer);
  if (offer.status === "pending") {
    // Rule: one pending offer per negotiation. If the server's own "superseded" event is late or lost, do not show two.
    offers = offers.map((other) =>
      other.id !== offer.id && other.status === "pending" && other.created_at <= offer.created_at
        ? { ...other, status: "superseded" as const }
        : other,
    );
  }
  return { ...detail, offers, latest_offer: offers[offers.length - 1] ?? null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function useNegotiationRoom(id: string, myId: string | undefined) {
  const queryClient = useQueryClient();
  const key = useMemo(() => negotiationKeys.detail(id), [id]);

  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [socketError, setSocketError] = useState<string | null>(null);
  const echoTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const query = useQuery({
    queryKey: key,
    queryFn: () => api.get<NegotiationDetail>(`/negotiations/${id}`),
    refetchOnWindowFocus: true,
    retry: (count, error) => {
      const status = isRecord(error) && typeof error.status === "number" ? error.status : 0;
      return status >= 500 || status === 0 ? count < 2 : false;
    },
  });
  const detail = query.data;
  const refetch = query.refetch;

  const patch = useCallback(
    (update: (current: NegotiationDetail) => NegotiationDetail) => {
      queryClient.setQueryData<NegotiationDetail>(key, (current) => (current ? update(current) : current));
    },
    [queryClient, key],
  );

  const onEvent = useCallback(
    (event: NegotiationEvent) => {
      switch (event.type) {
        case "message": {
          patch((current) => applyMessage(current, event.data));
          if (event.data.sender.id !== myId) {
            setAnnouncement(`${event.data.sender.display_name} says: ${event.data.body}`);
          }
          break;
        }
        case "offer": {
          const offer = event.data;
          const known = queryClient.getQueryData<NegotiationDetail>(key)?.offers.find((o) => o.id === offer.id);
          patch((current) => applyOffer(current, offer));
          if (offer.sender_id !== myId && !known && offer.status === "pending") {
            setAnnouncement(
              `New ${offer.is_final ? "final offer" : "counteroffer"}: ${money(offer.amount)}, ${offer.delivery_days} days.`,
            );
          } else if (known && known.status !== offer.status) {
            setAnnouncement(`Offer of ${money(offer.amount)} is now ${offer.status}.`);
          }
          break;
        }
        case "status": {
          patch((current) => ({ ...current, status: event.data.status, contract_id: event.data.contract_id }));
          setAnnouncement(`Negotiation is now ${event.data.status}.`);
          // Acceptance timestamps, the proposal and the lists all changed with it.
          void refetch();
          void queryClient.invalidateQueries({ queryKey: ["negotiations", "list"] });
          void queryClient.invalidateQueries({ queryKey: ["contracts"] });
          break;
        }
        case "presence":
          setOnlineUserIds(event.data.online_user_ids);
          break;
        case "error":
          setSocketError(event.data.message);
          // The server refused something we sent over the socket: the oldest unconfirmed message is the one.
          setPending((list) => {
            const index = list.findIndex((p) => p.state === "sending");
            if (index === -1) return list;
            const next = list.slice();
            next[index] = { ...next[index]!, state: "failed" };
            return next;
          });
          void refetch();
          break;
        default:
          break;
      }
    },
    [patch, myId, queryClient, key, refetch],
  );

  const onReconnect = useCallback(() => {
    // Whatever was said while we were away is not replayed: fetch it.
    void refetch();
  }, [refetch]);

  const socket = useNegotiationSocket({
    negotiationId: id,
    enabled: detail?.status === "active" && Boolean(myId),
    onEvent,
    onReconnect,
  });
  const isLive = socket.state === "live";
  const isActive = detail?.status === "active";
  // REST fallback: while the socket is not live, poll so the room keeps moving.
  useEffect(() => {
    if (!isActive || isLive) return;
    const timer = setInterval(() => void refetch(), POLL_WHEN_DISCONNECTED_MS);
    return () => clearInterval(timer);
  }, [isActive, isLive, refetch]);

  // Drop a pending message once its confirmed twin is in the thread.
  useEffect(() => {
    if (!detail || pending.length === 0) return;
    const claimed = new Set<string>();
    const remaining = pending.filter((p) => {
      const twin = detail.messages.find(
        (m) => m.sender.id === myId && m.body.trim() === p.body && !p.seenIds.has(m.id) && !claimed.has(m.id),
      );
      if (!twin) return true;
      claimed.add(twin.id);
      const timer = echoTimers.current.get(p.tempId);
      if (timer) clearTimeout(timer);
      echoTimers.current.delete(p.tempId);
      return false;
    });
    if (remaining.length !== pending.length) setPending(remaining);
  }, [detail, pending, myId]);

  useEffect(() => {
    const timers = echoTimers.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const markFailed = useCallback((tempId: string) => {
    setPending((list) => list.map((p) => (p.tempId === tempId ? { ...p, state: "failed" } : p)));
  }, []);

  /** Takes whatever a write endpoint returned (the message, the offer or the whole negotiation) into the cache. */
  const absorb = useCallback(
    (result: unknown) => {
      if (!isRecord(result)) return;
      if (Array.isArray(result.offers) && Array.isArray(result.messages)) {
        queryClient.setQueryData<NegotiationDetail>(key, result as unknown as NegotiationDetail);
      } else if (typeof result.body === "string" && isRecord(result.sender)) {
        patch((current) => applyMessage(current, result as unknown as NegotiationMessage));
      } else if (typeof result.amount === "number" && typeof result.sender_id === "string") {
        patch((current) => applyOffer(current, result as unknown as Offer));
      }
    },
    [queryClient, key, patch],
  );

  const deliver = useCallback(
    (entry: PendingMessage) => {
      if (socket.sendMessage(entry.body)) {
        // Sent over the socket: the server's echo confirms it. No echo in time means check, then say so.
        const timer = setTimeout(() => {
          echoTimers.current.delete(entry.tempId);
          void refetch().finally(() => {
            // Give the reconciliation effect a turn before deciding it failed.
            setTimeout(() => markFailed(entry.tempId), 300);
          });
        }, ECHO_TIMEOUT_MS);
        echoTimers.current.set(entry.tempId, timer);
        return;
      }
      // Socket is down: plain REST.
      api
        .post<unknown>(`/negotiations/${id}/messages`, { body: entry.body })
        .then((result) => {
          absorb(result);
          return refetch();
        })
        .catch((error: unknown) => {
          markFailed(entry.tempId);
          setSocketError(error instanceof Error ? error.message : "The message could not be sent.");
        });
    },
    [socket, refetch, markFailed, id, absorb],
  );

  const sendMessage = useCallback(
    (rawBody: string) => {
      const body = rawBody.trim();
      if (!body) return;
      setSocketError(null);
      const entry: PendingMessage = {
        tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        body,
        createdAt: new Date().toISOString(),
        state: "sending",
        seenIds: new Set(queryClient.getQueryData<NegotiationDetail>(key)?.messages.map((m) => m.id) ?? []),
      };
      setPending((list) => [...list, entry]);
      deliver(entry);
    },
    [queryClient, key, deliver],
  );

  const retryMessage = useCallback(
    (tempId: string) => {
      const entry = pending.find((p) => p.tempId === tempId);
      if (!entry) return;
      const fresh: PendingMessage = {
        ...entry,
        state: "sending",
        seenIds: new Set(queryClient.getQueryData<NegotiationDetail>(key)?.messages.map((m) => m.id) ?? []),
      };
      setPending((list) => list.map((p) => (p.tempId === tempId ? fresh : p)));
      deliver(fresh);
    },
    [pending, queryClient, key, deliver],
  );

  const discardMessage = useCallback((tempId: string) => {
    setPending((list) => list.filter((p) => p.tempId !== tempId));
  }, []);

  const afterWrite = useCallback(
    (result: unknown) => {
      absorb(result);
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["negotiations", "list"] });
    },
    [absorb, refetch, queryClient],
  );
  const afterFailedWrite = useCallback(() => {
    // Most refusals mean the room moved on (superseded, expired, already agreed): show the truth.
    void refetch();
  }, [refetch]);

  const sendOffer = useMutation({
    mutationFn: (input: OfferInput) => api.post<unknown>(`/negotiations/${id}/offers`, input),
    onSuccess: afterWrite,
    onError: afterFailedWrite,
  });
  const acceptOffer = useMutation({
    mutationFn: (offerId: string) => api.post<NegotiationDetail>(`/negotiations/${id}/offers/${offerId}/accept`),
    onSuccess: (result) => {
      afterWrite(result);
      void queryClient.invalidateQueries({ queryKey: ["contracts"] });
    },
    onError: afterFailedWrite,
  });
  const rejectOffer = useMutation({
    mutationFn: (offerId: string) => api.post<NegotiationDetail>(`/negotiations/${id}/offers/${offerId}/reject`),
    onSuccess: afterWrite,
    onError: afterFailedWrite,
  });
  const leave = useMutation({
    mutationFn: () => api.post<NegotiationDetail>(`/negotiations/${id}/leave`),
    onSuccess: afterWrite,
    onError: afterFailedWrite,
  });

  return {
    query,
    detail,
    connection: socket.state,
    retryInSeconds: socket.retryInSeconds,
    reconnectNow: socket.reconnectNow,
    // Presence is only known while the socket is up.
    onlineUserIds: isLive ? onlineUserIds : EMPTY_IDS,
    pending,
    sendMessage,
    retryMessage,
    discardMessage,
    sendOffer,
    acceptOffer,
    rejectOffer,
    leave,
    announcement,
    socketError,
    clearSocketError: useCallback(() => setSocketError(null), []),
  };
}

export type NegotiationRoom = ReturnType<typeof useNegotiationRoom>;
