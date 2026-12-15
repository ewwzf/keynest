// 批量导入：CSV 导入与加密备份恢复共用。负责清洗、去重、加密落库与 v1 快照。

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { accountFields, accountVersions, accounts } from "@/db/schema";
import { ACCOUNT_STATUS, CATEGORIES, type CategoryId } from "./catalog";
import { encryptSnapshot, encryptValue } from "./crypto";
import { db } from "./db";
import { ensureDefaultProject } from "./projects";

export const importFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z][a-zA-Z0-9_.-]*$/),
  label: z.string().max(80).nullish(),
  value: z.string().max(20000),
  isSecret: z.boolean().optional()
});

export const importItemSchema = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.string().max(32).nullish(),
  status: z.string().max(16).nullish(),
  favorite: z.boolean().optional(),
  username: z.string().max(200).nullish(),
  url: z.string().max(500).nullish(),
  notes: z.string().max(8000).nullish(),
  tags: z.array(z.string().max(32)).max(20).optional(),
  fields: z.array(importFieldSchema).max(50).optional()
});

export type ImportItem = z.infer<typeof importItemSchema>;

export type NormalizedImport = {
  title: string;
  category: CategoryId;
  status: string;
  favorite: boolean;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  fields: { key: string; label: string | null; value: string; isSecret: boolean }[];
};

const clean = (value: string | null | undefined): string | null => {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
};

export const normalizeImportItem = (item: ImportItem): NormalizedImport => {
  const category = CATEGORIES.some((entry) => entry.id === item.category) ? (item.category as CategoryId) : "other";
  const status = (ACCOUNT_STATUS as readonly string[]).includes(item.status ?? "") ? (item.status as string) : "active";

  const tags: string[] = [];
  const seenTags = new Set<string>();
  for (const raw of item.tags ?? []) {
    const tag = raw.trim().slice(0, 32);
    if (!tag || seenTags.has(tag)) continue;
    seenTags.add(tag);
    tags.push(tag);
    if (tags.length >= 20) break;
  }

  const fields: NormalizedImport["fields"] = [];
  const seenKeys = new Set<string>();
  for (const field of item.fields ?? []) {
    const key = field.key.trim();
    const value = field.value; // 密码/密钥原样保留，不做 trim
    if (!value.trim() || seenKeys.has(key)) continue;
    seenKeys.add(key);
    fields.push({ key, label: clean(field.label)?.slice(0, 80) ?? null, value, isSecret: field.isSecret ?? true });
  }

  return {
    title: item.title.trim().slice(0, 120),
    category,
    status,
    favorite: Boolean(item.favorite),
    username: clean(item.username)?.slice(0, 200) ?? null,
    url: clean(item.url)?.slice(0, 500) ?? null,
    notes: clean(item.notes)?.slice(0, 8000) ?? null,
    tags,
    fields
  };
};

const dedupeKey = (title: string, username: string | null): string =>
  `${title.trim().toLowerCase()}\u0000${(username ?? "").trim().toLowerCase()}`;

export type ImportResult = { imported: number; skipped: number; importedIds: string[] };

/**
 * 批量写入账号。skipDuplicates 时，标题 + 用户名都相同的账号视为重复（已存在或本批次里先出现的）。
 * 全部在一个事务里：中途失败一条都不会落库。
 */
export const importAccounts = async (
  userId: string,
  rawItems: ImportItem[],
  options: { skipDuplicates?: boolean } = {}
): Promise<ImportResult> => {
  const projectId = await ensureDefaultProject(userId);
  const skipDuplicates = options.skipDuplicates ?? true;
  const items = rawItems.map(normalizeImportItem);

  const existing = skipDuplicates
    ? await db
        .select({ title: accounts.title, username: accounts.username })
        .from(accounts)
        .where(and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt)))
    : [];
  const existingKeys = new Set(existing.map((row) => dedupeKey(row.title, row.username)));

  const toCreate: NormalizedImport[] = [];
  let skipped = 0;
  for (const item of items) {
    const key = dedupeKey(item.title, item.username ?? null);
    if (skipDuplicates && existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(key);
    toCreate.push(item);
  }

  const importedIds: string[] = [];
  if (toCreate.length > 0) {
    await db.transaction(async (tx) => {
      for (const item of toCreate) {
        const [account] = await tx
          .insert(accounts)
          .values({
            projectId,
            title: item.title,
            category: item.category,
            username: item.username,
            url: item.url,
            notes: item.notes,
            tags: item.tags,
            status: item.status,
            favorite: item.favorite
          })
          .returning({ id: accounts.id });

        if (item.fields.length > 0) {
          await tx.insert(accountFields).values(
            item.fields.map((field) => ({
              accountId: account.id,
              key: field.key,
              label: field.label,
              valueCipher: encryptValue(field.value, account.id, field.key),
              isSecret: field.isSecret
            }))
          );
        }

        await tx.insert(accountVersions).values({
          accountId: account.id,
          version: 1,
          snapshotCipher: encryptSnapshot(
            {
              title: item.title,
              category: item.category,
              username: item.username,
              url: item.url,
              notes: item.notes,
              tags: item.tags,
              status: item.status,
              fields: item.fields.map((field) => ({
                key: field.key,
                label: field.label,
                value: field.value,
                isSecret: field.isSecret
              }))
            },
            account.id
          ),
          createdBy: userId
        });

        importedIds.push(account.id);
      }
    });
  }

  return { imported: importedIds.length, skipped, importedIds };
};