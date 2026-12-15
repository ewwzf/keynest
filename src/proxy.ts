import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

// Next 16 起 middleware 的约定文件改名为 proxy。
// 页面守卫在边缘做一次，API 里每个 route 还会再校验一次（不信任网关层，
// 将来把 proxy 摘掉也不会突然裸奔）。
export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const user = token ? await verifySessionToken(token) : null;

  if (pathname.startsWith("/api/auth")) return NextResponse.next();

  // 登录页必须对未登录放行，否则会重定向到自己形成死循环
  if (pathname === "/login") {
    if (!user) return NextResponse.next();
    const target = request.nextUrl.clone();
    target.pathname = "/accounts";
    target.search = "";
    return NextResponse.redirect(target);
  }

  if (!user) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "未登录" }, { status: 401 });
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/accounts/:path*",
    "/spaces/:path*",
    "/residential/:path*",
    "/services/:path*",
    "/security/:path*",
    "/servers/:path*",
    "/logs/:path*",
    "/config/:path*",
    "/settings/:path*",
    "/audit/:path*",
    "/api/:path*",
    "/login"
  ]
};