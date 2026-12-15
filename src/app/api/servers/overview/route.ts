import os from "node:os";

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields, accounts } from "@/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db, pool } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import type { ServersOverview } from "@/lib/types";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

type DbInfoRow = { version: string; name: string; size: string };

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const memory = process.memoryUsage();

  const [dbInfoResult, tableResult, serverAccountRows] = await Promise.all([
    db.execute<DbInfoRow>(
      sql`select version() as version, current_database() as name, pg_database_size(current_database())::text as size`
    ),
    db.execute<{ name: string; rows: number }>(sql`
      select 'accounts' as name, count(*)::int as "rows" from accounts where deleted_at is null
      union all select 'account_fields', count(*)::int from account_fields
      union all select 'account_versions', count(*)::int from account_versions
      union all select 'residential_proxies', count(*)::int from residential_proxies where deleted_at is null
      union all select 'audit_events', count(*)::int from audit_events
      union all select 'app_config', count(*)::int from app_config
      union all select 'projects', count(*)::int from projects
      union all select 'users', count(*)::int from users
    `),
    db
      .select({
        id: accounts.id,
        title: accounts.title,
        username: accounts.username,
        url: accounts.url,
        status: accounts.status,
        updatedAt: accounts.updatedAt
      })
      .from(accounts)
      .where(and(eq(accounts.projectId, projectId), eq(accounts.category, "server"), isNull(accounts.deletedAt)))
      .orderBy(desc(accounts.updatedAt))
      .limit(20)
  ]);

  const dbInfo = dbInfoResult.rows[0];
  const tableRows = tableResult.rows;

  const ids = serverAccountRows.map((row) => row.id);
  const fieldCountRows =
    ids.length > 0
      ? await db
          .select({ accountId: accountFields.accountId, n: sql<number>`count(*)::int` })
          .from(accountFields)
          .where(inArray(accountFields.accountId, ids))
          .groupBy(accountFields.accountId)
      : [];
  const fieldCountMap = new Map(fieldCountRows.map((row) => [row.accountId, Number(row.n)]));

  const overview: ServersOverview = {
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      pid: process.pid,
      uptimeSec: Math.round(process.uptime()),
      cpuCores: os.cpus().length,
      memory: {
        rss: memory.rss,
        heapUsed: memory.heapUsed,
        heapTotal: memory.heapTotal,
        total: os.totalmem(),
        free: os.freemem()
      },
      nodeEnv: process.env.NODE_ENV ?? "development"
    },
    database: {
      version: dbInfo ? dbInfo.version.split(" on ")[0] : "unknown",
      name: dbInfo?.name ?? "unknown",
      sizeBytes: Number(dbInfo?.size ?? 0),
      pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
      tables: tableRows.map((row) => ({ name: row.name, rows: Number(row.rows) }))
    },
    serverAccounts: serverAccountRows.map((row) => ({
      id: row.id,
      title: row.title,
      username: row.username,
      url: row.url,
      status: row.status,
      fieldCount: fieldCountMap.get(row.id) ?? 0,
      updatedAt: row.updatedAt.toISOString()
    }))
  };

  return NextResponse.json(overview);
};