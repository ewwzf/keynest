import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { VaultApp } from "@/components/vault-app";
import { getSessionUser } from "@/lib/auth";
import type { SortKey } from "@/lib/types";
import { loadShellContext } from "@/lib/sidebar";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const firstValue = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export default async function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [params, shell] = await Promise.all([searchParams, loadShellContext(user.id)]);

  const category = firstValue(params.category).trim() || "all";
  const favorite = firstValue(params.favorite) === "1";
  const tag = firstValue(params.tag).trim() || null;
  const sort: SortKey = shell.config.defaultSort;

  return (
    <AppShell email={user.email} workspaceName={shell.config.workspaceName} initialCounts={shell.counts}>
      <VaultApp
        initialCategory={category}
        initialFavorite={favorite}
        initialTag={tag}
        initialSort={sort}
        defaultCategory={shell.config.defaultCategory}
      />
    </AppShell>
  );
}