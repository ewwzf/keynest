import { and, asc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields, accountVersions, accounts } from "@/db/schema";
import { getOwnedAccount } from "@/lib/account-access";
import { recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { encryptSnapshot, decryptValue, encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { updateAccountSchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

type RouteContext = { params: Promise<{ id: string }> };

export const GET = async (_request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const fields = await db
    .select({
      key: accountFields.key,
      label: accountFields.label,
      isSecret: accountFields.isSecret,
      updatedAt: accountFields.updatedAt
    })
    .from(accountFields)
    .where(eq(accountFields.accountId, account.id))
    .orderBy(asc(accountFields.createdAt));

  return NextResponse.json({
    account: { ...account, fields },
    // 密文值永远不出现在这个响应里，要明文只能走 reveal
  });
};

export const PATCH = async (request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const parsed = updateAccountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const payload = parsed.data;

  // 只改收藏：不动 updatedAt、不重写字段、不生成版本快照——收藏是浏览行为，不该把版本历史刷满
  const onlyFavorite = payload.favorite !== undefined && Object.keys(payload).every((key) => key === "favorite");
  if (onlyFavorite) {
    await db.update(accounts).set({ favorite: payload.favorite }).where(eq(accounts.id, account.id));
    await recordAudit({
      actorId: userId,
      action: "account.favorite",
      accountId: account.id,
      metadata: { favorite: payload.favorite }
    });
    return NextResponse.json({ ok: true });
  }

  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({
        title: payload.title?.trim() ?? account.title,
        category: payload.category ?? account.category,
        username: payload.username !== undefined ? payload.username?.trim() || null : account.username,
        url: payload.url !== undefined ? payload.url?.trim() || null : account.url,
        notes: payload.notes !== undefined ? payload.notes?.trim() || null : account.notes,
        tags: payload.tags ? [...new Set(payload.tags.map((tag) => tag.trim()).filter(Boolean))] : account.tags,
        status: payload.status ?? account.status,
        favorite: payload.favorite ?? account.favorite,
        updatedAt: new Date()
      })
      .where(eq(accounts.id, account.id));

    // 快照要存「完整真实值」，所以先把现有密文解出来：
    // 否则用户只改标题时，提交上来的字段值是空串，快照里就成了一堆空值，回溯等于没得回。
    const existing = await tx
      .select({
        key: accountFields.key,
        label: accountFields.label,
        isSecret: accountFields.isSecret,
        valueCipher: accountFields.valueCipher
      })
      .from(accountFields)
      .where(eq(accountFields.accountId, account.id));
    const existingByKey = new Map(existing.map((row) => [row.key, row.valueCipher]));
    const currentPlain = new Map<string, string>();
    for (const row of existing) {
      try {
        currentPlain.set(row.key, decryptValue(row.valueCipher, account.id, row.key));
      } catch {
        // 解不开的（例如主密钥轮换过）就留空，至少不阻塞本次更新
      }
    }

    // fields 传了就是「整组替换」，UI 编辑时直接提交当前全量字段，避免逐字段 diff 的歧义。
    // value 为空串表示「这个字段不动」：沿用原密文，否则编辑一次标题就会把所有密钥清空。
    if (payload.fields) {
      await tx.delete(accountFields).where(eq(accountFields.accountId, account.id));
      if (payload.fields.length > 0) {
        await tx.insert(accountFields).values(
          payload.fields.map((field) => ({
            accountId: account.id,
            key: field.key,
            label: field.label ?? null,
            valueCipher:
              field.value === "" && existingByKey.has(field.key)
                ? existingByKey.get(field.key)!
                : encryptValue(field.value, account.id, field.key),
            isSecret: field.isSecret
          }))
        );
      }
    }

    const [{ maxVersion }] = await tx
      .select({ maxVersion: sql<number>`coalesce(max(${accountVersions.version}), 0)` })
      .from(accountVersions)
      .where(eq(accountVersions.accountId, account.id));

    const snapshot = {
      title: payload.title ?? account.title,
      category: payload.category ?? account.category,
      username: payload.username ?? account.username,
      url: payload.url ?? account.url,
      notes: payload.notes ?? account.notes,
      tags: payload.tags ?? account.tags,
      status: payload.status ?? account.status,
      fields: payload.fields
        ? payload.fields.map((field) => ({
            key: field.key,
            label: field.label ?? null,
            isSecret: field.isSecret,
            value: field.value !== "" ? field.value : currentPlain.get(field.key) ?? ""
          }))
        : existing.map((row) => ({
            key: row.key,
            label: row.label,
            isSecret: row.isSecret,
            value: currentPlain.get(row.key) ?? ""
          }))
    };

    await tx.insert(accountVersions).values({
      accountId: account.id,
      version: Number(maxVersion) + 1,
      snapshotCipher: encryptSnapshot(snapshot, account.id),
      createdBy: userId
    });
  });

  await recordAudit({
    actorId: userId,
    action: "account.update",
    accountId: account.id,
    metadata: { fieldsReplaced: Boolean(payload.fields) }
  });

  return NextResponse.json({ ok: true });
};

export const DELETE = async (_request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  // 软删：误删能从库里捞回来，审计也仍然指得到这条记录
  await db.update(accounts).set({ deletedAt: new Date() }).where(and(eq(accounts.id, account.id)));
  await recordAudit({ actorId: userId, action: "account.delete", accountId: account.id });

  return NextResponse.json({ ok: true });
};