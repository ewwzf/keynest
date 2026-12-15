import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { ServersView } from "@/components/servers-view";
import { getSessionUser } from "@/lib/auth";
import { loadShellContext } from "@/lib/sidebar";

export default async function ServersPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const shell = await loadShellContext(user.id);

  return (
    <AppShell email={user.email} workspaceName={shell.config.workspaceName} initialCounts={shell.counts}>
      <ServersView />
    </AppShell>
  );
}