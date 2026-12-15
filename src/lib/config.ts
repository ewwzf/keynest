import { eq } from "drizzle-orm";

import { appConfig } from "@/db/schema";

import { CATEGORIES, type CategoryId } from "./catalog";
import { db } from "./db";
import { ensureDefaultProject } from "./projects";
import type { AppConfig, ProxyProtocol, SortKey } from "./types";

export const DEFAULT_CONFIG: AppConfig = {
  workspaceName: "Keynest",
  defaultCategory: "ai",
  defaultSort: "recent",
  sessionHours: 168,
  defaultProxyProtocol: "socks5",
  residentialService: true
};

export const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG) as (keyof AppConfig)[];

export const SORT_KEYS: SortKey[] = ["recent", "name", "fields"];
export const PROXY_PROTOCOLS: ProxyProtocol[] = ["socks5", "http", "https"];

// 校验并归一化：库里的值可能来自旧版本或被手工改坏，读出来一律兜底到默认值，
// 不能让一条脏配置把整个工作台打挂。
export const normalizeConfig = (stored: Map<string, unknown>): AppConfig => {
  const result: AppConfig = { ...DEFAULT_CONFIG };

  const name = stored.get("workspaceName");
  if (typeof name === "string" && name.trim().length > 0 && name.trim().length <= 40) {
    result.workspaceName = name.trim();
  }

  const category = stored.get("defaultCategory");
  if (typeof category === "string" && CATEGORIES.some((c) => c.id === category)) {
    result.defaultCategory = category as CategoryId;
  }

  const sort = stored.get("defaultSort");
  if (typeof sort === "string" && (SORT_KEYS as string[]).includes(sort)) {
    result.defaultSort = sort as SortKey;
  }

  const hours = stored.get("sessionHours");
  if (typeof hours === "number" && Number.isInteger(hours) && hours >= 1 && hours <= 168) {
    result.sessionHours = hours;
  }

  const protocol = stored.get("defaultProxyProtocol");
  if (typeof protocol === "string" && (PROXY_PROTOCOLS as string[]).includes(protocol)) {
    result.defaultProxyProtocol = protocol as ProxyProtocol;
  }

  const service = stored.get("residentialService");
  if (typeof service === "boolean") {
    result.residentialService = service;
  }

  return result;
};

export const getConfig = async (projectId: string): Promise<AppConfig> => {
  const rows = await db
    .select({ key: appConfig.key, value: appConfig.value })
    .from(appConfig)
    .where(eq(appConfig.projectId, projectId));
  return normalizeConfig(new Map(rows.map((row) => [row.key, row.value])));
};

export const updateConfig = async (projectId: string, patch: Partial<AppConfig>): Promise<AppConfig> => {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as [string, unknown][];
  for (const [key, value] of entries) {
    await db
      .insert(appConfig)
      .values({ projectId, key, value })
      .onConflictDoUpdate({
        target: [appConfig.projectId, appConfig.key],
        set: { value, updatedAt: new Date() }
      });
  }
  return getConfig(projectId);
};

// 登录时按用户空间的配置决定本次会话有效小时数
export const sessionHoursFor = async (userId: string): Promise<number> => {
  const projectId = await ensureDefaultProject(userId);
  const config = await getConfig(projectId);
  return config.sessionHours;
};