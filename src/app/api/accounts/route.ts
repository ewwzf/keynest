import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields, accountVersions, accounts } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { encryptSnapshot, encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import type { AccountCounts } from "@/lib/types";
import { createAccountSchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

export const GET = async (request: Request) => {
  let userId: string;
  try {
    const user = await requireUser();
    userId = user.id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim();
  const category = url.searchParams.get("category")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const favorite = url.searchParams.get("favorite") === "1";
  const tag = url.searchParams.get("tag")?.trim();

  const conditions = [eq(accounts.projectId, projectId), isNull(accounts.deletedAt)];
  if (category && category !== "all") conditions.push(eq(accounts.category, category));
  if (status && status !== "all") conditions.push(eq(accounts.status, status));
  if (favorite) conditions.push(eq(accounts.favorite, true));
  if (tag) conditions.push(sql`${accounts.tags} @> ARRAY[${tag}]::text[]`);
  if (q) {
    // 搜索增强：按空白拆成多个关键词，关键词之间 AND、每个词对 5 个字段 OR。
    // 显式转义 LIKE 通配符（\ % _），避免搜「100%」或「a_b」时变成模式匹配。
    const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 8);
    for (const token of tokens) {
      const like = `%${escapeLike(token)}%`;
      const search = or(
        ilike(accounts.title, like),
        ilike(accounts.username, like),
        ilike(accounts.url, like),
        ilike(accounts.notes, like),
        sql`array_to_string(${accounts.tags}, ' ') ILIKE ${like}`
      );
      if (search) conditions.push(search);
    }
  }

  const scope = and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt));

  // 列表、全局计数（侧边栏/概览条）、字段统计互不依赖，一起发
  const [rows, facetRows, fieldStatRows] = await Promise.all([
    db
      .select()
      .from(accounts)
      .where(and(...conditions))
      .orderBy(desc(accounts.favorite), desc(accounts.updatedAt))
      .limit(200),
    db.select({ category: accounts.category, favorite: accounts.favorite, tags: accounts.tags }).from(accounts).where(scope),
    db
      .select({
        total: sql<number>`count(*)::int`,
        secret: sql<number>`count(*) filter (where ${accountFields.isSecret})::int`
      })
      .from(accountFields)
      .innerJoin(accounts, eq(accounts.id, accountFields.accountId))
      .where(scope)
  ]);

  const ids = rows.map((row) => row.id);
  const fields = ids.length
    ? await db
        .select({
          accountId: accountFields.accountId,
          key: accountFields.key,
          label: accountFields.label,
          isSecret: accountFields.isSecret
        })
        .from(accountFields)
        .where(inArray(accountFields.accountId, ids))
    : [];

  const byAccount = new Map<string, { key: string; label: string | null; isSecret: boolean }[]>();
  for (const field of fields) {
    const list = byAccount.get(field.accountId) ?? [];
    list.push({ key: field.key, label: field.label, isSecret: field.isSecret });
    byAccount.set(field.accountId, list);
  }

  const byCategory: Record<string, number> = {};
  const tagCounts = new Map<string, number>();
  let favoriteCount = 0;
  for (const item of facetRows) {
    if (item.favorite) favoriteCount += 1;
    byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
    for (const tag of item.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }

  const counts: AccountCounts = {
    all: facetRows.length,
    favorite: favoriteCount,
    byCategory,
    tags: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "zh-CN"))
      .slice(0, 12),
    fields: {
      total: fieldStatRows[0]?.total ?? 0,
      secret: fieldStatRows[0]?.secret ?? 0
    }
  };

  return NextResponse.json({
    counts,
    accounts: rows.map((row) => ({
      id: row.id,
      title: row.title,
      category: row.category,
      username: row.username,
      url: row.url,
      notes: row.notes,
      tags: row.tags,
      status: row.status,
      favorite: row.favorite,
      updatedAt: row.updatedAt,
      fields: byAccount.get(row.id) ?? []
    }))
  });
};

export const POST = async (request: Request) => {
  let user: { id: string };
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const parsed = createAccountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const payload = parsed.data;
  const filledFields = payload.fields.filter((field) => field.value.length > 0);
  const projectId = await ensureDefaultProject(user.id);

  const created = await db.transaction(async (tx) => {
    const [account] = await tx
      .insert(accounts)
      .values({
        projectId,
        title: payload.title.trim(),
        category: payload.category,
        username: payload.username?.trim() || null,
        url: payload.url?.trim() || null,
        notes: payload.notes?.trim() || null,
        tags: [...new Set(payload.tags.map((tag) => tag.trim()).filter(Boolean))],
        status: payload.status,
        favorite: payload.favorite
      })
      .returning();

    if (filledFields.length > 0) {
      await tx.insert(accountFields).values(
        filledFields.map((field) => ({
          accountId: account.id,
          key: field.key,
          label: field.label ?? null,
          valueCipher: encryptValue(field.value, account.id, field.key),
          isSecret: field.isSecret
        }))
      );
    }

    const snapshot = {
      title: account.title,
      category: account.category,
      username: account.username,
      url: account.url,
      notes: account.notes,
      tags: account.tags,
      status: account.status,
      fields: payload.fields.map((field) => ({ key: field.key, value: field.value, isSecret: field.isSecret }))
    };

    await tx.insert(accountVersions).values({
      accountId: account.id,
      version: 1,
      snapshotCipher: encryptSnapshot(snapshot, account.id),
      createdBy: user.id
    });

    return account;
  });

  await recordAudit({
    actorId: user.id,
    action: "account.create",
    accountId: created.id,
    metadata: { title: created.title, category: created.category }
  });

  return NextResponse.json({ account: { id: created.id } }, { status: 201 });
};