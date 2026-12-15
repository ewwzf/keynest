import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { decryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  RECOVERY_CODE_COUNT,
  encryptRecoveryHashes,
  generateRecoveryCodes,
  hashRecoveryCodes
} from "@/lib/recovery";
import { verifyTotp } from "@/lib/totp";

// 重新生成恢复码：必须同时过「当前密码」和「当前验证码」两关。
// 只有 session 不够——否则 session 被劫持的人能直接把恢复码换成自己的。
export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const body = (await request.json().catch(() => null)) as { password?: unknown; code?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (!password || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "需要当前密码和 6 位验证码" }, { status: 400 });
  }

  const found = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = found[0];
  if (!user?.totpSecretCipher) {
    return NextResponse.json({ error: "先启用两步验证，再生成恢复码" }, { status: 400 });
  }

  const passwordOk = await argon2.verify(user.passwordHash, password);
  if (!passwordOk) {
    await recordAudit({ actorId: userId, action: "security.recovery_codes_failed", ip: clientIp(request) });
    return NextResponse.json({ error: "密码不正确" }, { status: 401 });
  }

  const secret = decryptValue(user.totpSecretCipher, `user:${user.id}`, "totp");
  if (!verifyTotp(secret, code)) {
    await recordAudit({ actorId: userId, action: "security.recovery_codes_failed", ip: clientIp(request) });
    return NextResponse.json({ error: "验证码不正确" }, { status: 400 });
  }

  const codes = generateRecoveryCodes();
  const hashes = await hashRecoveryCodes(codes);
  const hadCodes = Boolean(user.totpRecoveryCodesCipher);

  // 一次性恢复码：argon2 哈希数组的 JSON，再用 AES-GCM 加密。明文只在生成那一刻出现一次。
// 重新生成的同时把「恢复码使用提醒」的计数清零——旧恢复码已全部作废。
await db
    .update(users)
    .set({
      totpRecoveryCodesCipher: encryptRecoveryHashes(userId, hashes),
      recoveryUsedCount: 0,
      recoveryLastUsedAt: null,
      recoveryAlertDismissedAt: null
    })
    .where(eq(users.id, userId));

  await recordAudit({
    actorId: userId,
    action: hadCodes ? "security.recovery_codes_regenerated" : "security.recovery_codes_created",
    ip: clientIp(request),
    metadata: { count: RECOVERY_CODE_COUNT }
  });

  return NextResponse.json({ codes, recoveryRemaining: RECOVERY_CODE_COUNT });
};