import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountVersions, users } from "@/db/schema";
import { getOwnedAccount } from "@/lib/account-access";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

type RouteContext = { params: Promise<{ id: string }> };

// 只列版本号、时间和操作者，不碰快照内容：
// 列表页一次解密 N 份 JSON 没有意义，等用户点开某一条再解。
export const GET = async (_request: Request, context: RouteContext) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const { id } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const rows = await db
    .select({
      id: accountVersions.id,
      version: accountVersions.version,
      createdAt: accountVersions.createdAt,
      actorEmail: users.email
    })
    .from(accountVersions)
    .leftJoin(users, eq(users.id, accountVersions.createdBy))
    .where(eq(accountVersions.accountId, account.id))
    .orderBy(desc(accountVersions.version))
    .limit(50);

  return NextResponse.json({ versions: rows });
};