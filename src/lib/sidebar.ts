import { and, eq, isNull, sql } from "drizzle-orm";

import { accounts, residentialProxies, users } from "@/db/schema";

import { getConfig } from "./config";
import { db } from "./db";
import { ensureDefaultProject, listProjects, type ProjectSummary } from "./projects";
import { countRecoveryRemaining } from "./recovery";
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

// 恢复码提醒：上一轮生成以来用过恢复码，或剩余数量偏低（≤2）时，在全局顶部提示
export type RecoveryAlert = {
  usedCount: number;
  lastUsedAt: string | null;
  remaining: number | null;
  low: boolean;
};

export type ShellContext = {
  userId: string;
  projectId: string;
  projectName: string;
  projects: ProjectSummary[];
  config: AppConfig;
  counts: SidebarCounts;
  recoveryAlert: RecoveryAlert | null;
};

// 每个受保护页面开头都走这一条：拿到活跃空间、空间列表、配置、侧栏计数和恢复码提醒
export const loadShellContext = async (userId: string): Promise<ShellContext> => {
  const projectId = await ensureDefaultProject(userId);
  const [config, counts, projects, userRows] = await Promise.all([
    getConfig(projectId),
    getSidebarCounts(projectId),
    listProjects(userId),
    db
      .select({
        totpSecretCipher: users.totpSecretCipher,
        totpRecoveryCodesCipher: users.totpRecoveryCodesCipher,
        recoveryUsedCount: users.recoveryUsedCount,
        recoveryLastUsedAt: users.recoveryLastUsedAt,
        recoveryAlertDismissedAt: users.recoveryAlertDismissedAt
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
  ]);

  const active = projects.find((item) => item.id === projectId);
  const projectName = active?.name ?? "默认空间";

  let recoveryAlert: RecoveryAlert | null = null;
  const user = userRows[0];
  if (user) {
    const remaining = countRecoveryRemaining(userId, user.totpRecoveryCodesCipher);
    const lastUsedAt = user.recoveryLastUsedAt;
    const dismissedAt = user.recoveryAlertDismissedAt;
    // 用户点过「知道了」并且之后没有新的恢复码使用记录，就不再打扰
    const isDismissed =
      dismissedAt !== null && (lastUsedAt === null || dismissedAt.getTime() >= lastUsedAt.getTime());
    const usedUnseen = user.recoveryUsedCount > 0 && lastUsedAt !== null;
    const low = Boolean(user.totpSecretCipher) && remaining !== null && remaining <= 2;
    if (!isDismissed && (usedUnseen || low)) {
      recoveryAlert = {
        usedCount: user.recoveryUsedCount,
        lastUsedAt: lastUsedAt ? lastUsedAt.toISOString() : null,
        remaining,
        low
      };
    }
  }

  return { userId, projectId, projectName, projects, config, counts, recoveryAlert };
};