import { and, desc, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { ServicesView, type QuickProxy } from "@/components/services-view";
import { residentialProxies, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { countRecoveryRemaining } from "@/lib/recovery";
import { loadShellContext } from "@/lib/sidebar";
import type { ServiceState } from "@/lib/types";

export default async function ServicesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const shell = await loadShellContext(user.id);

  const [userRows, proxyRows] = await Promise.all([
    db
      .select({ totpSecretCipher: users.totpSecretCipher, totpRecoveryCodesCipher: users.totpRecoveryCodesCipher })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1),
    db
      .select({
        id: residentialProxies.id,
        label: residentialProxies.label,
        host: residentialProxies.host,
        port: residentialProxies.port,
        protocol: residentialProxies.protocol,
        status: residentialProxies.status,
        expiresAt: residentialProxies.expiresAt,
        country: residentialProxies.country
      })
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, shell.projectId), isNull(residentialProxies.deletedAt)))
      .orderBy(desc(residentialProxies.createdAt))
  ]);

  const userRow = userRows[0];
  const proxies: QuickProxy[] = proxyRows.map((row) => ({
    id: row.id,
    label: row.label,
    host: row.host,
    port: row.port,
    protocol: row.protocol,
    status: row.status,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    country: row.country
  }));

  const state: ServiceState = {
    residential: shell.config.residentialService,
    totpEnabled: Boolean(userRow?.totpSecretCipher),
    recoveryRemaining: countRecoveryRemaining(user.id, userRow?.totpRecoveryCodesCipher ?? null),
    proxies: {
      total: proxies.length,
      active: proxies.filter((proxy) => proxy.status === "active").length,
      disabled: proxies.filter((proxy) => proxy.status === "disabled").length
    }
  };

  return (
    <AppShell email={user.email} workspaceName={shell.config.workspaceName} initialCounts={shell.counts}>
      <ServicesView initial={state} proxies={proxies} />
    </AppShell>
  );
}