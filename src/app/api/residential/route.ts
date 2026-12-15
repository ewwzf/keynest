import { randomUUID } from "node:crypto";

import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";

import { residentialProxies } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { proxyListColumns, rowToProxyItem } from "@/lib/proxy-access";
import { parseExpiresAt, PROXY_PASSWORD_FIELD, proxyAadId } from "@/lib/residential";
import { createProxySchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

const cleanTags = (tags: string[]) => [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
const cleanText = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const [rows, config] = await Promise.all([
    db
      .select(proxyListColumns)
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
      .orderBy(desc(residentialProxies.createdAt)),
    getConfig(projectId)
  ]);

  return NextResponse.json({
    proxies: rows.map(rowToProxyItem),
    serviceEnabled: config.residentialService
  });
};

export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const config = await getConfig(projectId);
  if (!config.residentialService) {
    return NextResponse.json({ error: "静态住宅服务已关闭，请先在「服务开关」中开启" }, { status: 403 });
  }

  const parsed = createProxySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const payload = parsed.data;
  const id = randomUUID();
  const password = payload.password ?? "";
  const expiresAt = parseExpiresAt(payload.expiresAt);
  if (payload.expiresAt && !expiresAt) {
    return NextResponse.json({ error: "到期时间格式不正确" }, { status: 400 });
  }

  const [created] = await db
    .insert(residentialProxies)
    .values({
      id,
      projectId,
      label: payload.label,
      provider: cleanText(payload.provider),
      country: cleanText(payload.country),
      city: cleanText(payload.city),
      host: payload.host,
      port: payload.port,
      protocol: payload.protocol,
      username: cleanText(payload.username),
      passwordCipher: password ? encryptValue(password, proxyAadId(id), PROXY_PASSWORD_FIELD) : null,
      status: payload.status,
      expiresAt,
      note: payload.note?.trim() || null,
      tags: cleanTags(payload.tags)
    })
    .returning(proxyListColumns);

  await recordAudit({
    actorId: userId,
    action: "residential.create",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: created.label, host: created.host, port: created.port }
  });

  return NextResponse.json({ proxy: rowToProxyItem(created) }, { status: 201 });
};