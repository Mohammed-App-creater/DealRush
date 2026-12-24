"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { PlatformStats, ProjectDetail, ProjectSummary, Skill } from "./types";

/** The skill catalogue changes rarely; keep it for the session. */
export function useSkills() {
  return useQuery({ queryKey: ["skills"], queryFn: () => api.get<Skill[]>("/skills"), staleTime: 10 * 60_000 });
}

export function usePlatformStats() {
  return useQuery({ queryKey: ["stats"], queryFn: () => api.get<PlatformStats>("/stats"), staleTime: 60_000 });
}

export function useFeaturedProjects() {
  return useQuery({ queryKey: ["projects", "featured"], queryFn: () => api.get<ProjectSummary[]>("/projects/featured"), staleTime: 60_000 });
}

export const projectKey = (id: string) => ["projects", "detail", id] as const;

export function useProject(id: string) {
  return useQuery({ queryKey: projectKey(id), queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
}
