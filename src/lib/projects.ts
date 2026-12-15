import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";

import { accounts, projects, residentialProxies } from "@/db/schema";

import { db } from "./db";

// 多空间：projects 表就是「空间」。活跃空间记在 cookie（kn_project）里，
// 所有业务接口照旧调用 ensureDefaultProject(userId)，语义变成「解析当前活跃空间」。
export const PROJECT_COOKIE = "kn_project";
export const DEFAULT_PROJECT_NAME = "默认空间";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string): boolean => UUID_RE.test(value);

export type ProjectSummary = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  accountCount: number;
  proxyCount: number;
};

// 空间切换 cookie 与登录 cookie 不是一回事：只决定「当前在哪个空间」，不带凭证，一年有效。
export const projectCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.COOKIE_SECURE === "1",
  maxAge: 60 * 60 * 24 * 365
});

export class ProjectError extends Error {}

export const getOwnedProject = async (userId: string, projectId: string) => {
  if (!isUuid(projectId)) return null;
  const rows = await db
    .select({ id: projects.id, name: projects.name, description: projects.description, createdAt: projects.createdAt })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.ownerId, userId)))
    .limit(1);
  return rows[0] ?? null;
};

// 解析活跃空间：cookie 指向的、确实属于当前用户的空间；
// 否则回退到最早创建的空间（就是「默认空间」）；一个都没有就建默认空间。
export const getActiveProjectId = async (userId: string): Promise<string> => {
  let cookieId: string | undefined;
  try {
    cookieId = (await cookies()).get(PROJECT_COOKIE)?.value;
  } catch {
    // 非请求上下文（脚本、某些服务端调用）拿不到 cookie，直接走默认空间
  }

  if (cookieId && isUuid(cookieId)) {
    const owned = await getOwnedProject(userId, cookieId);
    if (owned) return owned.id;
  }

  const existing = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.ownerId, userId))
    .orderBy(asc(projects.createdAt), asc(projects.id))
    .limit(1);

  if (existing[0]) return existing[0].id;

  const inserted = await db
    .insert(projects)
    .values({ ownerId: userId, name: DEFAULT_PROJECT_NAME })
    .returning({ id: projects.id });

  return inserted[0].id;
};

// 兼容旧调用点：全站 30+ 处调用的这个名字，现在等同于「取当前活跃空间」
export const ensureDefaultProject = getActiveProjectId;

export const listProjects = async (userId: string): Promise<ProjectSummary[]> => {
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt
    })
    .from(projects)
    .where(eq(projects.ownerId, userId))
    .orderBy(asc(projects.createdAt), asc(projects.id));

  if (rows.length === 0) return [];

  const [accountCounts, proxyCounts] = await Promise.all([
    db
      .select({ projectId: accounts.projectId, total: sql<number>`count(*)::int` })
      .from(accounts)
      .where(isNull(accounts.deletedAt))
      .groupBy(accounts.projectId),
    db
      .select({ projectId: residentialProxies.projectId, total: sql<number>`count(*)::int` })
      .from(residentialProxies)
      .where(isNull(residentialProxies.deletedAt))
      .groupBy(residentialProxies.projectId)
  ]);

  const accountMap = new Map(accountCounts.map((row) => [row.projectId, Number(row.total)]));
  const proxyMap = new Map(proxyCounts.map((row) => [row.projectId, Number(row.total)]));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    accountCount: accountMap.get(row.id) ?? 0,
    proxyCount: proxyMap.get(row.id) ?? 0
  }));
};

export const getProjectUsage = async (projectId: string) => {
  const [accountRows, proxyRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(accounts)
      .where(and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt))),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
  ]);
  return {
    accounts: Number(accountRows[0]?.total ?? 0),
    proxies: Number(proxyRows[0]?.total ?? 0)
  };
};

export const createProject = async (userId: string, name: string, description: string | null): Promise<ProjectSummary> => {
  const trimmed = name.trim();
  if (!trimmed) throw new ProjectError("空间名称不能为空");
  if (trimmed.length > 40) throw new ProjectError("空间名称最多 40 个字符");

  const existing = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.ownerId, userId), sql`lower(${projects.name}) = lower(${trimmed})`))
    .limit(1);
  if (existing[0]) throw new ProjectError("已经有同名空间了");

  const inserted = await db
    .insert(projects)
    .values({ ownerId: userId, name: trimmed, description: description?.trim() ? description.trim().slice(0, 200) : null })
    .returning({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt
    });

  const row = inserted[0];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    accountCount: 0,
    proxyCount: 0
  };
};

export const updateProject = async (
  userId: string,
  projectId: string,
  patch: { name?: string; description?: string | null }
): Promise<ProjectSummary> => {
  if (!isUuid(projectId)) throw new ProjectError("空间不存在");
  const owned = await getOwnedProject(userId, projectId);
  if (!owned) throw new ProjectError("空间不存在");

  const changes: { name?: string; description?: string | null; updatedAt: Date } = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) throw new ProjectError("空间名称不能为空");
    if (trimmed.length > 40) throw new ProjectError("空间名称最多 40 个字符");
    const dup = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.ownerId, userId),
          sql`lower(${projects.name}) = lower(${trimmed})`,
          sql`${projects.id} <> ${projectId}`
        )
      )
      .limit(1);
    if (dup[0]) throw new ProjectError("已经有同名空间了");
    changes.name = trimmed;
  }
  if (patch.description !== undefined) {
    changes.description = patch.description?.trim() ? patch.description.trim().slice(0, 200) : null;
  }

  await db.update(projects).set(changes).where(eq(projects.id, projectId));

  const list = await listProjects(userId);
  return list.find((item) => item.id === projectId)!;
};

export const deleteProject = async (userId: string, projectId: string): Promise<{ name: string }> => {
  if (!isUuid(projectId)) throw new ProjectError("空间不存在");
  const owned = await getOwnedProject(userId, projectId);
  if (!owned) throw new ProjectError("空间不存在");

  const all = await db.select({ id: projects.id }).from(projects).where(eq(projects.ownerId, userId));
  if (all.length <= 1) throw new ProjectError("至少要保留一个空间");

  const usage = await getProjectUsage(projectId);
  if (usage.accounts > 0 || usage.proxies > 0) {
    const parts: string[] = [];
    if (usage.accounts > 0) parts.push(`${usage.accounts} 个账号`);
    if (usage.proxies > 0) parts.push(`${usage.proxies} 条住宅线路`);
    throw new ProjectError(`空间里还有 ${parts.join("、")}，清空或移走之后再删除`);
  }

  await db.delete(projects).where(eq(projects.id, projectId));
  return { name: owned.name };
};