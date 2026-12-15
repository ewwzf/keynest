import { and, eq, isNull, sql } from "drizzle-orm";

import { accounts, residentialProxies } from "@/db/schema";

import { getConfig } from "./config";
import { db } from "./db";
import { ensureDefaultProject } from "./projects";
import type { AppConfig, SidebarCounts } from "./types";

// 侧栏计数：每次导航由服务端算好传给 AppShell，前端改动数据后再拉 /api/sidebar 刷新
export const getSidebarCounts = async (projectId: string): Promise<SidebarCounts> => {
  const [accountRows, proxyRows] = await Promise.all([
    db
      .select({ category: accounts.category, favorite: accounts.favorite, tags: accounts.tags })
      .from(accounts)
      .where(and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt))),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
  ]);

  const byCategory: Record<string, number> = {};
  const tagMap = new Map<string, number>();
  let favorite = 0;
  for (const row of accountRows) {
    byCategory[row.category] = (byCategory[row.category] ?? 0) + 1;
    if (row.favorite) favorite += 1;
    for (const tag of row.tags) tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
  }
  const tags = [...tagMap.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "zh-Hans-CN"));

  return {
    all: accountRows.length,
    favorite,
    residential: Number(proxyRows[0]?.total ?? 0),
    byCategory,
    tags
  };
};

export type ShellContext = { userId: string; projectId: string; config: AppConfig; counts: SidebarCounts };

// 每个受保护页面开头都走这一条：拿到 projectId、配置和侧栏计数
export const loadShellContext = async (userId: string): Promise<ShellContext> => {
  const projectId = await ensureDefaultProject(userId);
  const [config, counts] = await Promise.all([getConfig(projectId), getSidebarCounts(projectId)]);
  return { userId, projectId, config, counts };
};