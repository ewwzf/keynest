import { and, eq, isNull } from "drizzle-orm";

import { accounts } from "@/db/schema";

import { db } from "./db";
import { ensureDefaultProject } from "./projects";

// 所有单账号读写的唯一入口：把「这个账号属于当前用户的空间」这件事收敛到一处，
// 避免每个 route 各写一遍 where 条件、漏掉一处就越权。
export const getOwnedAccount = async (userId: string, accountId: string) => {
  const projectId = await ensureDefaultProject(userId);
  const rows = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.projectId, projectId), isNull(accounts.deletedAt)))
    .limit(1);

  return rows[0] ?? null;
};