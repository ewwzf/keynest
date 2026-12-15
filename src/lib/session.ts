import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "kn_session";
const SESSION_DAYS = 7;

const secretKey = (): Uint8Array => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET 未配置");
  return new TextEncoder().encode(secret);
};

export type SessionUser = { id: string; email: string };

export const createSessionToken = async (user: SessionUser): Promise<string> =>
  new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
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

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  // Secure 不能跟着 NODE_ENV 走：本地用 next start 跑在 http://localhost 时，
  // 带 Secure 的 Cookie 不会被回传，表现就是登录成功但立刻 401。
  // 真正上 HTTPS 反代时把 COOKIE_SECURE 设为 1。
  secure: process.env.COOKIE_SECURE === "1",
  maxAge: SESSION_DAYS * 24 * 60 * 60
};