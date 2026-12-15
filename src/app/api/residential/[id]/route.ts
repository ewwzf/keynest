import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { residentialProxies } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { getOwnedProxy, proxyListColumns, rowToProxyItem } from "@/lib/proxy-access";
import { parseExpiresAt, PROXY_PASSWORD_FIELD, proxyAadId } from "@/lib/residential";
import { updateProxySchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

type RouteContext = { params: Promise<{ id: string }> };

const cleanTags = (tags: string[]) => [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
const cleanText = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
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
  const existing = await getOwnedProxy(userId, id);
  if (!existing) return NextResponse.json({ error: "线路不存在" }, { status: 404 });

  const projectId = await ensureDefaultProject(userId);
  const config = await getConfig(projectId);
  if (!config.residentialService) {
    return NextResponse.json({ error: "静态住宅服务已关闭，请先在「服务开关」中开启" }, { status: 403 });
  }

  const parsed = updateProxySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }
  const payload = parsed.data;

  // 到期时间：没传 = 不动；传空串 = 清空；传日期 = 更新
  let expiresAt = existing.expiresAt;
  if (payload.expiresAt !== undefined) {
    expiresAt = parseExpiresAt(payload.expiresAt);
    if (payload.expiresAt && !expiresAt) {
      return NextResponse.json({ error: "到期时间格式不正确" }, { status: 400 });
    }
  }

  // 密码：没传或空串 = 保持原值（编辑其它字段不会把密码洗掉）；传了就重新加密
  const password = payload.password?.trim() ? payload.password : "";
  const passwordCipher = password
    ? encryptValue(password, proxyAadId(existing.id), PROXY_PASSWORD_FIELD)
    : existing.passwordCipher;

  const [updated] = await db
    .update(residentialProxies)
    .set({
      label: payload.label ?? existing.label,
      provider: payload.provider !== undefined ? cleanText(payload.provider) : existing.provider,
      country: payload.country !== undefined ? cleanText(payload.country) : existing.country,
      city: payload.city !== undefined ? cleanText(payload.city) : existing.city,
      host: payload.host ?? existing.host,
      port: payload.port ?? existing.port,
      protocol: payload.protocol ?? existing.protocol,
      username: payload.username !== undefined ? cleanText(payload.username) : existing.username,
      passwordCipher,
      status: payload.status ?? existing.status,
      expiresAt,
      note: payload.note !== undefined ? payload.note?.trim() || null : existing.note,
      tags: payload.tags ? cleanTags(payload.tags) : existing.tags,
      updatedAt: new Date()
    })
    .where(eq(residentialProxies.id, existing.id))
    .returning(proxyListColumns);

  await recordAudit({
    actorId: userId,
    action: "residential.update",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: updated.label, passwordChanged: Boolean(password) }
  });

  return NextResponse.json({ proxy: rowToProxyItem(updated) });
};

export const DELETE = async (request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id } = await context.params;
  const existing = await getOwnedProxy(userId, id);
  if (!existing) return NextResponse.json({ error: "线路不存在" }, { status: 404 });

  // 软删，和账号一致：误删可恢复，审计仍指得到
  await db.update(residentialProxies).set({ deletedAt: new Date() }).where(eq(residentialProxies.id, existing.id));

  await recordAudit({
    actorId: userId,
    action: "residential.delete",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: existing.label }
  });

  return NextResponse.json({ ok: true });
};