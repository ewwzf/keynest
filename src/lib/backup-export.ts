// 备份导出核心：/api/backup/export 与 scripts/auto-backup.ts 共用。
// 负责把当前空间的全部明文解出来并组装成 BackupPayload；任何一条解不开都抛错，避免导出半份备份。

import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

import { accountFields, accounts, residentialProxies } from "@/db/schema";

import type { BackupAccount, BackupPayload, BackupProxy } from "./backup";
import { getConfig } from "./config";
import { decryptValue } from "./crypto";
import { db } from "./db";
import { PROXY_PASSWORD_FIELD, proxyAadId } from "./residential";
import type { ExportAccount } from "./transfer";

export class BackupBuildError extends Error {}

export type ExportAccountsResult = {
  accountRows: (typeof accounts.$inferSelect)[];
  exportAccounts: ExportAccount[];
  fieldCount: number;
};

export const collectExportAccounts = async (projectId: string): Promise<ExportAccountsResult> => {
  const accountRows = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt)))
    .orderBy(desc(accounts.favorite), desc(accounts.updatedAt));

  const ownedIds = accountRows.map((row) => row.id);
  const fieldRows = ownedIds.length
    ? await db
        .select()
        .from(accountFields)
        .where(inArray(accountFields.accountId, ownedIds))
        .orderBy(asc(accountFields.createdAt))
    : [];

  const titleById = new Map(accountRows.map((row) => [row.id, row.title]));
  const fieldsByAccount = new Map<string, BackupAccount["fields"]>();
  let fieldCount = 0;

  for (const row of fieldRows) {
    let value: string;
    try {
      value = decryptValue(row.valueCipher, row.accountId, row.key);
    } catch {
      throw new BackupBuildError(
        `账号「${titleById.get(row.accountId) ?? ""}」的字段 ${row.key} 无法解密，已中止导出`
      );
    }
    const list = fieldsByAccount.get(row.accountId) ?? [];
    list.push({ key: row.key, label: row.label, value, isSecret: row.isSecret });
    fieldsByAccount.set(row.accountId, list);
    fieldCount += 1;
  }

  const exportAccounts: ExportAccount[] = accountRows.map((row) => ({
    title: row.title,
    category: row.category,
    status: row.status,
    favorite: row.favorite,
    username: row.username,
    url: row.url,
    notes: row.notes,
    tags: row.tags,
    fields: fieldsByAccount.get(row.id) ?? []
  }));

  return { accountRows, exportAccounts, fieldCount };
};

export const collectExportProxies = async (projectId: string): Promise<BackupProxy[]> => {
  const proxyRows = await db
    .select()
    .from(residentialProxies)
    .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
    .orderBy(asc(residentialProxies.createdAt));

  return proxyRows.map((row) => {
    let password: string | null = null;
    if (row.passwordCipher) {
      try {
        password = decryptValue(row.passwordCipher, proxyAadId(row.id), PROXY_PASSWORD_FIELD);
      } catch {
        password = null;
      }
    }
    return {
      label: row.label,
      provider: row.provider,
      country: row.country,
      city: row.city,
      host: row.host,
      port: row.port,
      protocol: row.protocol,
      username: row.username,
      password,
      status: row.status,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      note: row.note,
      tags: row.tags,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString()
    };
  });
};

export type BackupBundle = {
  payload: BackupPayload;
  accounts: number;
  fields: number;
  proxies: number;
};

// 组装一份完整的加密备份明文载荷（还没加密）
export const buildBackupPayload = async (projectId: string): Promise<BackupBundle> => {
  const [{ accountRows, exportAccounts, fieldCount }, proxies, config] = await Promise.all([
    collectExportAccounts(projectId),
    collectExportProxies(projectId),
    getConfig(projectId)
  ]);

  const payload: BackupPayload = {
    exportedAt: new Date().toISOString(),
    workspaceName: config.workspaceName,
    accounts: accountRows.map((row, index) => ({
      ...exportAccounts[index],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString()
    })),
    proxies
  };

  return {
    payload,
    accounts: exportAccounts.length,
    fields: fieldCount,
    proxies: proxies.length
  };
};