import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { decryptValue, encryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  RECOVERY_CODE_COUNT,
  decryptRecoveryHashes,
  encryptRecoveryHashes,
  generateRecoveryCodes,
  hashRecoveryCodes
} from "@/lib/recovery";
import { generateTotpSecret, groupSecret, otpauthUri, verifyTotp } from "@/lib/totp";

// 待确认的 secret 只放进程内存：5 分钟内不确认就作废。
// 不入库是故意的——没验证过一次，就不能算「已启用」。
const pending = new Map<string, { secret: string; at: number }>();
const PENDING_TTL = 5 * 60_000;

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

const loadUser = async (userId: string) => {
  const found = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return found[0] ?? null;
};

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const user = await loadUser(userId);
  if (!user) return NextResponse.json({ error: "用户不存在" }, { status: 404 });

  // 0 = 生成过但已用完；null = 从没生成过
  let recoveryRemaining: number | null = null;
  if (user.totpRecoveryCodesCipher) {
    try {
      recoveryRemaining = decryptRecoveryHashes(userId, user.totpRecoveryCodesCipher).length;
    } catch {
      recoveryRemaining = 0;
    }
  }

  return NextResponse.json({
    email: user.email,
    totpEnabled: Boolean(user.totpSecretCipher),
    recoveryRemaining,
    recoveryUsedCount: user.recoveryUsedCount,
    recoveryLastUsedAt: user.recoveryLastUsedAt ? user.recoveryLastUsedAt.toISOString() : null
  });
};

// 第一步：生成候选 secret，交给前端去录入 Authenticator，此时还没写库
export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const user = await loadUser(userId);
  if (!user) return NextResponse.json({ error: "用户不存在" }, { status: 404 });
  if (user.totpSecretCipher) {
    return NextResponse.json({ error: "已经启用过了，先关闭再重设" }, { status: 409 });
  }

  const secret = generateTotpSecret();
  pending.set(userId, { secret, at: Date.now() });

  await recordAudit({ actorId: userId, action: "security.totp_begin", ip: clientIp(request) });

  return NextResponse.json({
    secret,
    displaySecret: groupSecret(secret),
    uri: otpauthUri(user.email, secret)
  });
};

// 第二步：用户拿 Authenticator 里的 6 位码回来确认，验过才落库
export const PUT = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "请输入 6 位验证码" }, { status: 400 });
  }

  const candidate = pending.get(userId);
  if (!candidate || Date.now() - candidate.at > PENDING_TTL) {
    pending.delete(userId);
    return NextResponse.json({ error: "启用流程已过期，请重新开始" }, { status: 400 });
  }

  if (!verifyTotp(candidate.secret, code)) {
    return NextResponse.json({ error: "验证码不正确，检查手机时间是否准确" }, { status: 400 });
  }

  // 启用成功的同时发一组恢复码：明文只在这次响应里出现，库里落的是哈希的密文
  const recoveryCodes = generateRecoveryCodes();
  const recoveryHashes = await hashRecoveryCodes(recoveryCodes);

  await db
    .update(users)
    .set({
      totpSecretCipher: encryptValue(candidate.secret, `user:${userId}`, "totp"),
      totpRecoveryCodesCipher: encryptRecoveryHashes(userId, recoveryHashes),
      recoveryUsedCount: 0,
      recoveryLastUsedAt: null,
      recoveryAlertDismissedAt: null
    })
    .where(eq(users.id, userId));
  pending.delete(userId);

  await recordAudit({
    actorId: userId,
    action: "security.totp_enabled",
    ip: clientIp(request),
    metadata: { recoveryCodes: RECOVERY_CODE_COUNT }
  });

  return NextResponse.json({ ok: true, recoveryCodes });
};

// 关闭：必须同时给当前密码和当前验证码，防止 session 被劫持后直接摘掉二步
export const DELETE = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const body = (await request.json().catch(() => null)) as { password?: unknown; code?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (!password || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "需要当前密码和 6 位验证码" }, { status: 400 });
  }

  const user = await loadUser(userId);
  if (!user?.totpSecretCipher) {
    return NextResponse.json({ error: "当前没有启用二步验证" }, { status: 400 });
  }

  const passwordOk = await argon2.verify(user.passwordHash, password);
  if (!passwordOk) {
    await recordAudit({ actorId: userId, action: "security.totp_disable_failed", ip: clientIp(request) });
    return NextResponse.json({ error: "密码不正确" }, { status: 401 });
  }

  const secret = decryptValue(user.totpSecretCipher, `user:${user.id}`, "totp");
  if (!verifyTotp(secret, code)) {
    return NextResponse.json({ error: "验证码不正确" }, { status: 400 });
  }

  const hadRecoveryCodes = Boolean(user.totpRecoveryCodesCipher);
  await db
    .update(users)
    .set({
      totpSecretCipher: null,
      totpRecoveryCodesCipher: null,
      recoveryUsedCount: 0,
      recoveryLastUsedAt: null,
      recoveryAlertDismissedAt: null
    })
    .where(eq(users.id, userId));
  await recordAudit({
    actorId: userId,
    action: "security.totp_disabled",
    ip: clientIp(request),
    metadata: { clearedRecoveryCodes: hadRecoveryCodes }
  });

  return NextResponse.json({ ok: true });
};