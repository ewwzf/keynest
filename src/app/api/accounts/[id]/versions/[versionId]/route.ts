import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields, accountVersions, accounts } from "@/db/schema";
import { getOwnedAccount } from "@/lib/account-access";
import { recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { decryptSnapshot, encryptSnapshot, encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import type { AccountSnapshot } from "@/lib/types";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

type RouteContext = { params: Promise<{ id: string; versionId: string }> };

export const GET = async (_request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id, versionId } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const found = await db
    .select()
    .from(accountVersions)
    .where(and(eq(accountVersions.id, versionId), eq(accountVersions.accountId, account.id)))
    .limit(1);
  const version = found[0];
  if (!version) return NextResponse.json({ error: "版本不存在" }, { status: 404 });

  let snapshot: AccountSnapshot;
  try {
    snapshot = decryptSnapshot<AccountSnapshot>(version.snapshotCipher, account.id);
  } catch {
    return NextResponse.json({ error: "快照无法解密（主密钥可能已轮换）" }, { status: 500 });
  }

  // 打开历史快照等同于看到当时的明文，必须留痕
  await recordAudit({
    actorId: userId,
    action: "account.version_view",
    accountId: account.id,
    metadata: { version: version.version }
  });

  return NextResponse.json({
    version: {
      id: version.id,
      version: version.version,
      createdAt: version.createdAt,
      snapshot
    }
  });
};

// 恢复：把快照写回账号当前状态，并生成一条新版本记录（历史本身不改写）
export const POST = async (_request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id, versionId } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const found = await db
    .select()
    .from(accountVersions)
    .where(and(eq(accountVersions.id, versionId), eq(accountVersions.accountId, account.id)))
    .limit(1);
  const version = found[0];
  if (!version) return NextResponse.json({ error: "版本不存在" }, { status: 404 });

  let snapshot: AccountSnapshot;
  try {
    snapshot = decryptSnapshot<AccountSnapshot>(version.snapshotCipher, account.id);
  } catch {
    return NextResponse.json({ error: "快照无法解密（主密钥可能已轮换）" }, { status: 500 });
  }

  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({
        title: snapshot.title ?? account.title,
        category: snapshot.category ?? account.category,
        // 快照里没有这个键 = 当时还没这个字段，保持现值；
        // 显式的 null 才代表「当时用户就是清空的」，要照搬。
        username: snapshot.username === undefined ? account.username : snapshot.username,
        url: snapshot.url === undefined ? account.url : snapshot.url,
        notes: snapshot.notes === undefined ? account.notes : snapshot.notes,
        tags: snapshot.tags === undefined ? account.tags : snapshot.tags,
        status: snapshot.status ?? account.status,
        updatedAt: new Date()
      })
      .where(eq(accounts.id, account.id));

    await tx.delete(accountFields).where(eq(accountFields.accountId, account.id));
    const fields = (snapshot.fields ?? []).filter((field) => field.key && field.value !== "");
    if (fields.length > 0) {
      await tx.insert(accountFields).values(
        fields.map((field) => ({
          accountId: account.id,
          key: field.key,
          label: field.label ?? null,
          valueCipher: encryptValue(field.value, account.id, field.key),
          isSecret: field.isSecret ?? true
        }))
      );
    }

    const [{ maxVersion }] = await tx
      .select({ maxVersion: sql<number>`coalesce(max(${accountVersions.version}), 0)` })
      .from(accountVersions)
      .where(eq(accountVersions.accountId, account.id));

    await tx.insert(accountVersions).values({
      accountId: account.id,
      version: Number(maxVersion) + 1,
      snapshotCipher: encryptSnapshot(
        { ...snapshot, fields },
        account.id
      ),
      createdBy: userId
    });
  });

  await recordAudit({
    actorId: userId,
    action: "account.version_restore",
    accountId: account.id,
    metadata: { fromVersion: version.version }
  });

  return NextResponse.json({ ok: true });
};