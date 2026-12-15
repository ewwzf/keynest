-- 0003：多空间 / 搜索增强 / 限流持久化 / 恢复码使用提醒
-- 本文件与 src/db/schema.ts 保持同步；所有语句幂等，可重复执行。

-- 1) 恢复码使用提醒
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "recovery_used_count" integer DEFAULT 0 NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "recovery_last_used_at" timestamp with time zone;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "recovery_alert_dismissed_at" timestamp with time zone;

-- 2) 多空间：空间描述与更新时间
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;

-- 3) 限流持久化
CREATE TABLE IF NOT EXISTS "rate_limits" (
  "key" text PRIMARY KEY NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  "window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "rate_limits_window_idx" ON "rate_limits" ("window_started_at");

-- 4) 搜索增强：pg_trgm + GIN 索引（ILIKE '%token%' 可走索引）
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "accounts_title_trgm_idx" ON "accounts" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "accounts_username_trgm_idx" ON "accounts" USING gin ("username" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "accounts_url_trgm_idx" ON "accounts" USING gin ("url" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "accounts_notes_trgm_idx" ON "accounts" USING gin ("notes" gin_trgm_ops);
-- 注：array_to_string 是 STABLE 函数，不能直接建表达式索引；标签仍走 tags 的 GIN 数组索引
CREATE INDEX IF NOT EXISTS "accounts_tags_gin_idx" ON "accounts" USING gin ("tags");