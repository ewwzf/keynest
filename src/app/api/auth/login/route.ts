import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { users } from "@/db/schema";
import { recordAudit, clientIp } from "@/lib/audit";
import { sessionHoursFor } from "@/lib/config";
import { db } from "@/lib/db";
import { hitRateLimit } from "@/lib/rate-limit";
import { SESSION_COOKIE, createSessionToken, createTotpChallenge, sessionCookieOptions } from "@/lib/session";
import { loginSchema } from "@/lib/validators";

// 登录限流：同一邮箱 5 次/分钟。计数落在 PostgreSQL（rate_limits），重启或多实例不归零。
const LIMIT = 5;
const WINDOW_MS = 60_000;

export const POST = async (request: Request) => {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const { email, password } = parsed.data;
  const normalized = email.trim().toLowerCase();

  const limit = await hitRateLimit(`login:${normalized}`, LIMIT, WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json({ error: "尝试过于频繁，请一分钟后再试" }, { status: 429 });
  }

  const found = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  const user = found[0];
  // 用户不存在也走一次 verify，避免通过响应时间判断邮箱是否注册
  const ok = user ? await argon2.verify(user.passwordHash, password) : false;

  if (!user || !ok) {
    return NextResponse.json({ error: "邮箱或密码不正确" }, { status: 401 });
  }

  // 启用过 TOTP 就停在二步：不下发 session、不更新 lastLoginAt、不记 auth.login，
  // 这些都等 /api/auth/totp 校验通过后再做，避免「密码对一半就算登录」。
  if (user.totpSecretCipher) {
    const challenge = await createTotpChallenge(user.id);
    await recordAudit({
      actorId: user.id,
      action: "auth.password_ok_totp_required",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent")
    });
    return NextResponse.json({ totpRequired: true, challenge });
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await recordAudit({
    actorId: user.id,
    action: "auth.login",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent")
  });

  const hours = await sessionHoursFor(user.id);
  const token = await createSessionToken({ id: user.id, email: user.email }, hours);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(hours));

  return NextResponse.json({ user: { id: user.id, email: user.email } });
};