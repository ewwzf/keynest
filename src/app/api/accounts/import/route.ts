import { NextResponse } from "next/server";
import { z } from "zod";

import { importAccounts, importItemSchema } from "@/lib/account-import";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";

const importSchema = z.object({
  items: z.array(importItemSchema).min(1, "没有可导入的条目").max(500, "一次最多导入 500 条，请分批导入"),
  skipDuplicates: z.boolean().optional(),
  source: z.string().max(32).optional()
});

export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const parsed = importSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const { items, skipDuplicates = true, source } = parsed.data;
  try {
    const result = await importAccounts(userId, items, { skipDuplicates });
    await recordAudit({
      actorId: userId,
      action: "account.import",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata: { imported: result.imported, skipped: result.skipped, total: items.length, source: source ?? "csv" }
    });
    return NextResponse.json({ imported: result.imported, skipped: result.skipped }, { status: 201 });
  } catch (error) {
    console.error("import failed:", error);
    return NextResponse.json({ error: "导入失败，数据已回滚" }, { status: 500 });
  }
};