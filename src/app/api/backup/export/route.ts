import argon2 from "argon2";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { accountFields, accounts, residentialProxies, users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { MIN_BACKUP_PASSPHRASE, encryptBackup, type BackupAccount, type BackupProxy } from "@/lib/backup";
import { getConfig } from "@/lib/config";
import { decryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { PROXY_PASSWORD_FIELD, proxyAadId } from "@/lib/residential";
import { buildChromeCsv, buildKeynestCsv, type ExportAccount } from "@/lib/transfer";

const bodySchema = z.discriminatedUnion("format", [
  z.object({
    format: z.literal("encrypted"),
    passphrase: z.string().min(MIN_BACKUP_PASSPHRASE, `备份口令至少 ${MIN_BACKUP_PASSPHRASE} 位`).max(200, "口令太长")
  }),
  z.object({
    format: z.literal("csv"),
    flavor: z.enum(["keynest", "chrome"]).default("keynest"),
    // 明文导出必须再输一次登录密码，防止 session 被借用后直接把全库拖走
    password: z.string().min(1, "请输入登录密码")
  })
]);

const stamp = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
};

export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const payload = parsed.data;
  const projectId = await ensureDefaultProject(userId);

  if (payload.format === "csv") {
    const found = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const passwordOk = found[0] ? await argon2.verify(found[0].passwordHash, payload.password) : false;
    if (!passwordOk) {
      return NextResponse.json({ error: "登录密码不正确" }, { status: 403 });
    }
  }

  // 一次性把所有明文解出来；任何一条解不开都中止，避免导出半份备份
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
  const fieldsByAccount = new Map<string, BackupAccount["fields"]>();
  let fieldCount = 0;

  for (const row of fieldRows) {
    let value: string;
    try {
      value = decryptValue(row.valueCipher, row.accountId, row.key);
    } catch {
      return NextResponse.json(
        { error: `账号「${accountRows.find((item) => item.id === row.accountId)?.title ?? ""}」的字段 ${row.key} 无法解密，已中止导出` },
        { status: 500 }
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

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent");

  if (payload.format === "csv") {
    const content = payload.flavor === "keynest" ? buildKeynestCsv(exportAccounts) : buildChromeCsv(exportAccounts);
    await recordAudit({
      actorId: userId,
      action: "backup.export",
      ip,
      userAgent,
      metadata: { format: "csv", flavor: payload.flavor, accounts: exportAccounts.length, fields: fieldCount }
    });
    return NextResponse.json({
      filename: `keynest-export-${stamp()}.csv`,
      mime: "text/csv;charset=utf-8",
      content
    });
  }

  const proxyRows = await db
    .select()
    .from(residentialProxies)
    .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
    .orderBy(asc(residentialProxies.createdAt));

  const exportProxies: BackupProxy[] = proxyRows.map((row) => {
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

  const config = await getConfig(projectId);
  const backup = encryptBackup(
    {
      exportedAt: new Date().toISOString(),
      workspaceName: config.workspaceName,
      accounts: accountRows.map((row, index) => ({
        ...exportAccounts[index],
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString()
      })),
      proxies: exportProxies
    },
    payload.passphrase
  );

  await recordAudit({
    actorId: userId,
    action: "backup.export",
    ip,
    userAgent,
    metadata: {
      format: "encrypted",
      accounts: exportAccounts.length,
      fields: fieldCount,
      proxies: exportProxies.length
    }
  });

  return NextResponse.json({
    filename: `keynest-backup-${stamp()}.knbackup`,
    mime: "application/json;charset=utf-8",
    content: JSON.stringify(backup, null, 2)
  });
};