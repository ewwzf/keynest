import { auditEvents } from "@/db/schema";

import { db } from "./db";

type AuditInput = {
  actorId: string | null;
  action: string;
  accountId?: string | null;
  fieldKey?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
};

// reveal 这类动作必须 fail closed：审计写不进去，就不该把明文给出去。
// 所以这里不吞异常，由调用方决定是回滚还是中断。
export const recordAudit = async (input: AuditInput): Promise<void> => {
  await db.insert(auditEvents).values({
    actorId: input.actorId,
    action: input.action,
    accountId: input.accountId ?? null,
    fieldKey: input.fieldKey ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
    metadata: input.metadata ?? null
  });
};

export const clientIp = (request: Request): string | null => {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return request.headers.get("x-real-ip");
};