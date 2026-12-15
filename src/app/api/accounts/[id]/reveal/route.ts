import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields } from "@/db/schema";
import { getOwnedAccount } from "@/lib/account-access";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { decryptValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { revealSchema } from "@/lib/validators";

// 明文只有这一条出口：鉴权 → 校验归属 → 解密 → 写审计。顺序不能换，
// 审计写失败就不返回明文（fail closed）。
export const POST = async (request: Request, context: { params: Promise<{ id: string }> }) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const { id } = await context.params;
  const account = await getOwnedAccount(userId, id);
  if (!account) return NextResponse.json({ error: "账号不存在" }, { status: 404 });

  const parsed = revealSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const rows = await db
    .select({ key: accountFields.key, valueCipher: accountFields.valueCipher })
    .from(accountFields)
    .where(and(eq(accountFields.accountId, account.id), inArray(accountFields.key, parsed.data.keys)));

  if (rows.length === 0) return NextResponse.json({ values: {} });

  const values: Record<string, string> = {};
  for (const row of rows) {
    values[row.key] = decryptValue(row.valueCipher, account.id, row.key);
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent");
  for (const row of rows) {
    await recordAudit({
      actorId: userId,
      action: "account.reveal",
      accountId: account.id,
      fieldKey: row.key,
      ip,
      userAgent
    });
  }

  return NextResponse.json({ values });
};