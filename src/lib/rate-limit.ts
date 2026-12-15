import { sql } from "drizzle-orm";

import { db } from "./db";

// 限流持久化：计数器落在 PostgreSQL 的 rate_limits 表，进程重启 / 换实例都不归零。
// 单条 INSERT ... ON CONFLICT DO UPDATE 原子完成「过期开新窗口 / 未过期 +1」。
export type RateLimitHit = {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSec: number;
};

export const hitRateLimit = async (key: string, limit: number, windowMs: number): Promise<RateLimitHit> => {
  const cutoff = new Date(Date.now() - windowMs);
  const result = await db.execute(sql`
    insert into rate_limits (key, count, window_started_at, updated_at)
    values (${key}, 1, now(), now())
    on conflict (key) do update set
      count = case
        when rate_limits.window_started_at <= ${cutoff} then 1
        else rate_limits.count + 1
      end,
      window_started_at = case
        when rate_limits.window_started_at <= ${cutoff} then now()
        else rate_limits.window_started_at
      end,
      updated_at = now()
    returning count, window_started_at
  `);

  const rows = result.rows as { count: number | string; window_started_at: Date | string }[];
  const row = rows[0];
  const count = Number(row?.count ?? 1);
  const startedRaw = row?.window_started_at;
  const startedMs = startedRaw instanceof Date ? startedRaw.getTime() : new Date(startedRaw ?? Date.now()).getTime();
  const retryAfterSec = Math.max(1, Math.ceil((startedMs + windowMs - Date.now()) / 1000));

  // 偶尔顺手清理一天前的过期计数，避免表无限增长；清理失败不影响限流本身
  if (Math.random() < 0.02) {
    void db
      .execute(sql`delete from rate_limits where window_started_at < now() - interval '1 day'`)
      .catch(() => undefined);
  }

  return {
    allowed: count <= limit,
    count,
    remaining: Math.max(0, limit - count),
    retryAfterSec
  };
};

export const clearRateLimit = async (key: string): Promise<void> => {
  await db.execute(sql`delete from rate_limits where key = ${key}`);
};