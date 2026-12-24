"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isApiError, loginUrl, registerUrl } from "./api";
import type { Me } from "./types";

export { loginUrl, registerUrl };

export const meKey = ["me"] as const;

/**
 * The signed-in user. `data` is `null` when nobody is signed in (the API answers 401),
 * `undefined` while loading. Errors other than 401 surface as `error`.
 */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return await api.get<Me>("/me");
      } catch (error) {
        if (isApiError(error) && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

/** Ends the session on the server (and at Keycloak), then leaves for the landing page. */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await api.post<void>("/auth/logout");
      } catch (error) {
        // Already signed out counts as success.
        if (!(isApiError(error) && error.status === 401)) throw error;
      }
    },
    onSuccess: () => {
      queryClient.clear();
      // A full page load on purpose: it drops every piece of in-memory state from the old session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    },
  });
}
