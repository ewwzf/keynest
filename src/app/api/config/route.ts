import { NextResponse } from "next/server";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig, updateConfig } from "@/lib/config";
import { ensureDefaultProject } from "@/lib/projects";
import type { AppConfig } from "@/lib/types";
import { configPatchSchema } from "@/lib/validators";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

const auth = async () => {
  try {
    return (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return null;
    throw error;
  }
};

export const GET = async () => {
  const userId = await auth();
  if (!userId) return unauthorized();
  const projectId = await ensureDefaultProject(userId);
  const config = await getConfig(projectId);
  return NextResponse.json({ config });
};

export const PATCH = async (request: Request) => {
  const userId = await auth();
  if (!userId) return unauthorized();

  const parsed = configPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const projectId = await ensureDefaultProject(userId);
  const before = await getConfig(projectId);

  const patch: Partial<AppConfig> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) patch[key as keyof AppConfig] = value as never;
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "没有需要保存的配置项" }, { status: 400 });
  }

  const after = await updateConfig(projectId, patch);

  const changed = (Object.keys(patch) as (keyof AppConfig)[]).filter((key) => before[key] !== after[key]);
  if (changed.length > 0) {
    const metadata: Record<string, unknown> = {};
    for (const key of changed) metadata[key] = after[key];
    await recordAudit({
      actorId: userId,
      action: "config.update",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata
    });
  }

  return NextResponse.json({ config: after, changed });
};