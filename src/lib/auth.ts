import { cookies } from "next/headers";

import { SESSION_COOKIE, verifySessionToken, type SessionUser } from "./session";

export class UnauthorizedError extends Error {
  constructor() {
    super("未登录");
  }
}

export const getSessionUser = async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
};

export const requireUser = async (): Promise<SessionUser> => {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user;
};