import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ProjectForm } from "@/components/projects/project-form";
import { OnlyRole } from "@/components/projects/role-notice";

export const metadata: Metadata = { title: "Post a project" };

export default function NewProjectPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Post a project"
        description="Describe the work and set a budget range. Publish now, or save a draft and come back to it."
      />
      <OnlyRole role="client" what="post projects">
        <ProjectForm />
      </OnlyRole>
    </div>
  );
}
