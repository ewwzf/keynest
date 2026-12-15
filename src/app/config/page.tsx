import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { ConfigView } from "@/components/config-view";
import { getSessionUser } from "@/lib/auth";
import { loadShellContext } from "@/lib/sidebar";

export default async function ConfigPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const shell = await loadShellContext(user.id);

  return (
    <AppShell email={user.email} workspaceName={shell.config.workspaceName} initialCounts={shell.counts}>
      <ConfigView initialConfig={shell.config} />
    </AppShell>
  );
}