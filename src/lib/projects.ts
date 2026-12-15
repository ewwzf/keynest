import { and, eq } from "drizzle-orm";

import { projects } from "@/db/schema";

import { db } from "./db";

// 个人自用：一个用户一个默认空间，先不暴露「多项目」的复杂度，
// 但数据模型里保留 projectId，将来要拆多空间不用改表结构。
export const ensureDefaultProject = async (userId: string): Promise<string> => {
  const existing = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.ownerId, userId), eq(projects.name, "默认空间")))
    .limit(1);

  if (existing[0]) return existing[0].id;

  const inserted = await db
    .insert(projects)
    .values({ ownerId: userId, name: "默认空间" })
    .returning({ id: projects.id });

  return inserted[0].id;
};