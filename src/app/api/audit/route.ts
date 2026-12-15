import { and, desc, eq, ilike, like, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accounts, auditEvents, users } from "@/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";

const GROUPS = new Set(["auth", "account", "security", "residential", "system"]);

// 搜索词里的 % _ \ 要转义，否则用户输入一个 % 就把整张表都搜出来了
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, "\\$&");

export const GET = async (request: Request) => {
  try {
    await requireUser();
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const params = new URL(request.url).searchParams;
  const rawLimit = Number(params.get("limit") ?? 100);
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 100, 1), 300);
  const group = params.get("group") ?? "";
  const q = (params.get("q") ?? "").trim().slice(0, 80);

  const conditions: SQL[] = [];
  if (GROUPS.has(group)) {
    if (group === "system") {
      // 系统组：服务开关 + 配置管理
      conditions.push(or(like(auditEvents.action, "service.%"), like(auditEvents.action, "config.%"))!);
    } else {
      conditions.push(like(auditEvents.action, `${group}.%`));
    }
  }
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(
      or(
        ilike(auditEvents.action, pattern),
        ilike(auditEvents.fieldKey, pattern),
        ilike(auditEvents.ip, pattern),
        ilike(accounts.title, pattern),
        ilike(users.email, pattern),
        ilike(sql`${auditEvents.metadata}::text`, pattern)
      )!
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [rows, totalRows, statRows] = await Promise.all([
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        fieldKey: auditEvents.fieldKey,
        createdAt: auditEvents.createdAt,
        ip: auditEvents.ip,
        actorEmail: users.email,
        accountId: auditEvents.accountId,
        accountTitle: accounts.title,
        metadata: auditEvents.metadata,
        userAgent: auditEvents.userAgent
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .leftJoin(accounts, eq(accounts.id, auditEvents.accountId))
      .where(where)
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .leftJoin(accounts, eq(accounts.id, auditEvents.accountId))
      .where(where),
    db
      .select({
        total: sql<number>`count(*)::int`,
        day: sql<number>`(count(*) filter (where ${auditEvents.createdAt} >= ${dayAgo}))::int`,
        reveals: sql<number>`(count(*) filter (where ${auditEvents.action} in ('account.reveal','residential.reveal','account.version_view')))::int`
      })
      .from(auditEvents)
  ]);

  const statRow = statRows[0];
  return NextResponse.json({
    events: rows,
    total: Number(totalRows[0]?.n ?? 0),
    stats: {
      total: Number(statRow?.total ?? 0),
      day: Number(statRow?.day ?? 0),
      reveals: Number(statRow?.reveals ?? 0)
    }
  });
};