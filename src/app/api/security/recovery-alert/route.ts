import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";

// 「知道了」：把恢复码提醒标记为已读（recoveryAlertDismissedAt = now）。
// 之后再有新的恢复码使用记录，或重新生成恢复码，提醒会重新出现。
export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  await db.update(users).set({ recoveryAlertDismissedAt: new Date() }).where(eq(users.id, userId));
  await recordAudit({
    actorId: userId,
    action: "security.recovery_alert_dismissed",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent")
  });

  return NextResponse.json({ ok: true });
};