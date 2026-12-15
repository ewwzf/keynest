import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "kn_session";
// 默认 7 天；实际发放时由 config.sessionHours 决定（1–168 小时）
export const DEFAULT_SESSION_HOURS = 168;

const secretKey = (): Uint8Array => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET 未配置");
  return new TextEncoder().encode(secret);
};

export type SessionUser = { id: string; email: string };

export const createSessionToken = async (
  user: SessionUser,
  hours: number = DEFAULT_SESSION_HOURS
): Promise<string> =>
  new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${Math.max(1, Math.round(hours))}h`)
    .sign(secretKey());

export const verifySessionToken = async (token: string): Promise<SessionUser | null> => {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (!payload.sub || typeof payload.email !== "string") return null;
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
};

export const sessionCookieOptions = (hours: number = DEFAULT_SESSION_HOURS) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  // Secure 不能跟着 NODE_ENV 走：本地用 next start 跑在 http://localhost 时，
  // 带 Secure 的 Cookie 不会被回传，表现就是登录成功但立刻 401。
  // 真正上 HTTPS 反代时把 COOKIE_SECURE 设为 1。
  secure: process.env.COOKIE_SECURE === "1",
  maxAge: Math.max(1, Math.round(hours)) * 60 * 60
});

// 密码通过、TOTP 还没过的中间态：短命 token，只能换一次二步验证。
// 不复用 session cookie，避免「半登录」状态被 proxy 当成已登录。
export const createTotpChallenge = async (userId: string): Promise<string> =>
  new SignJWT({ scope: "totp" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(secretKey());

export const verifyTotpChallenge = async (token: string): Promise<string | null> => {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (payload.scope !== "totp" || !payload.sub) return null;
    return payload.sub;
  } catch {
    return null;
  }
};