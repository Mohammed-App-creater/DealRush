import type { Metadata } from "next";
import { Suspense } from "react";
import { MyProjects } from "@/components/projects/my-projects";

export const metadata: Metadata = { title: "My projects" };

export default function MyProjectsPage() {
  return (
    <Suspense>
      <MyProjects />
    </Suspense>
  );
}
