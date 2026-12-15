import { and, desc, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { ResidentialView } from "@/components/residential-view";
import { residentialProxies } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { proxyListColumns, rowToProxyItem } from "@/lib/proxy-access";
import { loadShellContext } from "@/lib/sidebar";

export default async function ResidentialPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const shell = await loadShellContext(user.id);
  const rows = await db
    .select(proxyListColumns)
    .from(residentialProxies)
    .where(and(eq(residentialProxies.projectId, shell.projectId), isNull(residentialProxies.deletedAt)))
    .orderBy(desc(residentialProxies.createdAt));

  return (
    <AppShell email={user.email} workspaceName={shell.config.workspaceName} initialCounts={shell.counts}>
      <ResidentialView
        initialProxies={rows.map(rowToProxyItem)}
        initialServiceEnabled={shell.config.residentialService}
        defaultProtocol={shell.config.defaultProxyProtocol}
      />
    </AppShell>
  );
}