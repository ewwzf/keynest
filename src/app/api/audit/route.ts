import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accounts, auditEvents, users } from "@/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";

export const GET = async (request: Request) => {
  try {
    await requireUser();
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const limit = Math.min(Number(new URL(request.url).searchParams.get("limit") ?? 50), 200);

  const rows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      fieldKey: auditEvents.fieldKey,
      createdAt: auditEvents.createdAt,
      ip: auditEvents.ip,
      actorEmail: users.email,
      accountId: auditEvents.accountId,
      accountTitle: accounts.title
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorId))
    .leftJoin(accounts, eq(accounts.id, auditEvents.accountId))
    .orderBy(desc(auditEvents.createdAt))
    .limit(limit);

  return NextResponse.json({ events: rows });
};