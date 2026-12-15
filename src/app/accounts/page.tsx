import { redirect } from "next/navigation";

import { VaultApp } from "@/components/vault-app";
import { getSessionUser } from "@/lib/auth";

export default async function AccountsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return <VaultApp email={user.email} />;
}