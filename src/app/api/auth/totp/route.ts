import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { sessionHoursFor } from "@/lib/config";
import { decryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  consumeRecoveryCode,
  decryptRecoveryHashes,
  encryptRecoveryHashes,
  isValidRecoveryCodeFormat
} from "@/lib/recovery";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions, verifyTotpChallenge } from "@/lib/session";
import { verifyTotp } from "@/lib/totp";

// 二步验证的尝试次数单独限流：密码那关的 5 次限制不能替这里兜底，
// 否则拿到 challenge 的人可以慢慢穷举 6 位码。
const attempts = new Map<string, { count: number; resetAt: number }>();
const LIMIT = 5;
const WINDOW_MS = 5 * 60_000;

const hitLimit = (key: string): boolean => {
  const now = Date.now();
  const record = attempts.get(key);
  if (!record || record.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  record.count += 1;
  return record.count > LIMIT;
};

type Body = { challenge?: unknown; code?: unknown; recoveryCode?: unknown };

export const POST = async (request: Request) => {
  const body = (await request.json().catch(() => null)) as Body | null;
  const challenge = typeof body?.challenge === "string" ? body.challenge : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const recoveryCode = typeof body?.recoveryCode === "string" ? body.recoveryCode.trim() : "";
  const usingRecovery = recoveryCode.length > 0;

  if (!challenge) {
    return NextResponse.json({ error: "缺少验证凭证，请重新登录" }, { status: 400 });
  }
  if (usingRecovery) {
    if (!isValidRecoveryCodeFormat(recoveryCode)) {
      return NextResponse.json({ error: "恢复码是 8 位字母数字，格式如 ABCD-EFGH" }, { status: 400 });
    }
  } else if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "请输入 6 位验证码" }, { status: 400 });
  }

  const userId = await verifyTotpChallenge(challenge);
  if (!userId) {
    return NextResponse.json({ error: "验证已过期，请重新登录" }, { status: 401 });
  }

  if (hitLimit(userId)) {
    return NextResponse.json({ error: "验证码错误次数过多，请五分钟后再试" }, { status: 429 });
  }

  const found = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = found[0];
  if (!user?.totpSecretCipher) {
    return NextResponse.json({ error: "该账号未启用二步验证" }, { status: 400 });
  }

  const auditBase = {
    actorId: user.id,
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent")
  };

  // 走恢复码这条路：校验哈希 → 消耗掉这一条 → 把剩下的重新加密写回
  let recoveryRemaining: number | null = null;
  if (usingRecovery) {
    if (!user.totpRecoveryCodesCipher) {
      await recordAudit({ ...auditBase, action: "auth.totp_recovery_failed" });
      return NextResponse.json({ error: "该账号没有可用的恢复码" }, { status: 400 });
    }

    let remainingHashes: string[] | null = null;
    try {
      const hashes = decryptRecoveryHashes(user.id, user.totpRecoveryCodesCipher);
      remainingHashes = await consumeRecoveryCode(hashes, recoveryCode);
      if (remainingHashes) {
        await db
          .update(users)
          .set({ totpRecoveryCodesCipher: encryptRecoveryHashes(user.id, remainingHashes) })
          .where(eq(users.id, user.id));
        recoveryRemaining = remainingHashes.length;
      }
    } catch {
      remainingHashes = null;
    }

    if (!remainingHashes) {
      await recordAudit({ ...auditBase, action: "auth.totp_recovery_failed" });
      return NextResponse.json({ error: "恢复码无效或已经用过" }, { status: 401 });
    }

    attempts.delete(userId);
    await recordAudit({
      ...auditBase,
      action: "auth.totp_recovery_used",
      metadata: { remaining: recoveryRemaining }
    });
  } else {
    // TOTP 密钥用「user:<id>」作为伪 accountId 派生密钥，和账号字段共用一套加密实现
    const secret = decryptValue(user.totpSecretCipher, `user:${user.id}`, "totp");
    if (!verifyTotp(secret, code)) {
      await recordAudit({ ...auditBase, action: "auth.totp_failed" });
      return NextResponse.json({ error: "验证码不正确" }, { status: 401 });
    }
    attempts.delete(userId);
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await recordAudit({
    ...auditBase,
    action: "auth.login",
    metadata: usingRecovery ? { totp: true, recovery: true } : { totp: true }
  });

  const hours = await sessionHoursFor(user.id);
  const token = await createSessionToken({ id: user.id, email: user.email }, hours);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(hours));

  return NextResponse.json({
    user: { id: user.id, email: user.email },
    ...(usingRecovery ? { recoveryRemaining } : {})
  });
};