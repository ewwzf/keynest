import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { SpacesView } from "@/components/spaces-view";
import { getSessionUser } from "@/lib/auth";
import { loadShellContext } from "@/lib/sidebar";

export default async function SpacesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const shell = await loadShellContext(user.id);

  return (
    <AppShell email={user.email} shell={shell}>
      <SpacesView activeId={shell.projectId} initialProjects={shell.projects} />
    </AppShell>
  );
}