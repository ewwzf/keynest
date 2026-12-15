import { and, eq, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { residentialProxies, users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig, updateConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { countRecoveryRemaining } from "@/lib/recovery";
import type { ServiceState } from "@/lib/types";
import { serviceToggleSchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const [config, userRows, proxyRows] = await Promise.all([
    getConfig(projectId),
    db
      .select({ totpSecretCipher: users.totpSecretCipher, totpRecoveryCodesCipher: users.totpRecoveryCodesCipher })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`(count(*) filter (where ${residentialProxies.status} = 'active'))::int`,
        disabled: sql<number>`(count(*) filter (where ${residentialProxies.status} = 'disabled'))::int`
      })
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt)))
  ]);

  const user = userRows[0];
  const state: ServiceState = {
    residential: config.residentialService,
    totpEnabled: Boolean(user?.totpSecretCipher),
    recoveryRemaining: countRecoveryRemaining(userId, user?.totpRecoveryCodesCipher ?? null),
    proxies: {
      total: Number(proxyRows[0]?.total ?? 0),
      active: Number(proxyRows[0]?.active ?? 0),
      disabled: Number(proxyRows[0]?.disabled ?? 0)
    }
  };

  return NextResponse.json(state);
};

export const PATCH = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const parsed = serviceToggleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const projectId = await ensureDefaultProject(userId);
  const before = await getConfig(projectId);
  const after = await updateConfig(projectId, { residentialService: parsed.data.residential });

  if (before.residentialService !== after.residentialService) {
    await recordAudit({
      actorId: userId,
      action: "service.toggle",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata: { service: "residential", enabled: after.residentialService }
    });
  }

  return NextResponse.json({ residential: after.residentialService });
};