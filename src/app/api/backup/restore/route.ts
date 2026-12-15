import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { residentialProxies } from "@/db/schema";
import { importAccounts, importItemSchema } from "@/lib/account-import";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { BackupDecryptError, decryptBackup } from "@/lib/backup";
import { encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { PROXY_PASSWORD_FIELD, parseExpiresAt, proxyAadId } from "@/lib/residential";

const bodySchema = z.object({
  passphrase: z.string().min(1, "请输入备份口令").max(200),
  file: z.string().min(2, "备份文件为空").max(64 * 1024 * 1024, "备份文件过大"),
  skipDuplicates: z.boolean().optional()
});

const backupProxySchema = z.object({
  label: z.string().trim().min(1).max(80),
  provider: z.string().max(80).nullish(),
  country: z.string().max(40).nullish(),
  city: z.string().max(60).nullish(),
  host: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-zA-Z0-9._:-]+$/),
  port: z.coerce.number().int().min(1).max(65535),
  protocol: z.enum(["socks5", "http", "https"]).default("socks5"),
  username: z.string().max(120).nullish(),
  password: z.string().max(500).nullish(),
  status: z.enum(["active", "standby", "disabled"]).default("active"),
  expiresAt: z.string().max(40).nullish(),
  note: z.string().max(2000).nullish(),
  tags: z.array(z.string().max(32)).max(20).optional()
});

const clean = (value: string | null | undefined): string | null => {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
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

  let rawFile: unknown;
  try {
    rawFile = JSON.parse(parsed.data.file);
  } catch {
    return NextResponse.json({ error: "备份文件不是有效的 JSON" }, { status: 400 });
  }

  let payload;
  try {
    payload = decryptBackup(rawFile, parsed.data.passphrase);
  } catch (error) {
    if (error instanceof BackupDecryptError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }

  // 账号逐条校验：外部工具或旧版本产生的备份里可能混有不合规条目，坏的跳过、好的照常恢复
  const validAccounts = [];
  let invalidAccounts = 0;
  for (const entry of payload.accounts) {
    const result = importItemSchema.safeParse(entry);
    if (result.success) validAccounts.push(result.data);
    else invalidAccounts += 1;
  }

  if (validAccounts.length === 0 && payload.proxies.length === 0) {
    return NextResponse.json({ error: "备份里没有可恢复的账号或线路" }, { status: 400 });
  }

  const skipDuplicates = parsed.data.skipDuplicates ?? true;
  const accountResult = await importAccounts(userId, validAccounts, { skipDuplicates });

  // ---------- 静态住宅线路 ----------
  const projectId = await ensureDefaultProject(userId);
  const existingProxies = skipDuplicates
    ? await db
        .select({ label: residentialProxies.label, host: residentialProxies.host, port: residentialProxies.port })
        .from(residentialProxies)
        .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
    : [];
  const proxyKey = (label: string, host: string, port: number) => `${label.trim().toLowerCase()}|${host.trim().toLowerCase()}|${port}`;
  const seenProxies = new Set(existingProxies.map((row) => proxyKey(row.label, row.host, row.port)));

  const proxiesToCreate: z.infer<typeof backupProxySchema>[] = [];
  let skippedProxies = 0;
  let invalidProxies = 0;
  for (const entry of payload.proxies) {
    const result = backupProxySchema.safeParse(entry);
    if (!result.success) {
      invalidProxies += 1;
      continue;
    }
    const item = result.data;
    const key = proxyKey(item.label, item.host, item.port);
    if (skipDuplicates && seenProxies.has(key)) {
      skippedProxies += 1;
      continue;
    }
    seenProxies.add(key);
    proxiesToCreate.push(item);
  }

  if (proxiesToCreate.length > 0) {
    await db.transaction(async (tx) => {
      for (const item of proxiesToCreate) {
        const id = randomUUID();
        const password = item.password ?? "";
        const expiresAt = parseExpiresAt(item.expiresAt);
        await tx.insert(residentialProxies).values({
          id,
          projectId,
          label: item.label,
          provider: clean(item.provider),
          country: clean(item.country),
          city: clean(item.city),
          host: item.host,
          port: item.port,
          protocol: item.protocol,
          username: clean(item.username),
          passwordCipher: password ? encryptValue(password, proxyAadId(id), PROXY_PASSWORD_FIELD) : null,
          status: item.status,
          expiresAt,
          note: clean(item.note),
          tags: [...new Set((item.tags ?? []).map((tag) => tag.trim()).filter(Boolean))]
        });
      }
    });
  }

  await recordAudit({
    actorId: userId,
    action: "backup.restore",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: {
      accounts: accountResult.imported,
      proxies: proxiesToCreate.length,
      skippedAccounts: accountResult.skipped,
      skippedProxies,
      invalidAccounts: invalidAccounts + 0,
      invalidProxies,
      exportedAt: payload.exportedAt,
      skipDuplicates
    }
  });

  return NextResponse.json({
    accounts: accountResult.imported,
    skippedAccounts: accountResult.skipped,
    proxies: proxiesToCreate.length,
    skippedProxies,
    invalid: invalidAccounts + invalidProxies
  });
};