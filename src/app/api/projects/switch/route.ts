import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { PROJECT_COOKIE, getOwnedProject, projectCookieOptions } from "@/lib/projects";

// 切换活跃空间：只改 kn_project cookie，所有业务接口都通过 ensureDefaultProject 自动跟随。
export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const body = (await request.json().catch(() => null)) as { projectId?: unknown } | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  if (!projectId) return NextResponse.json({ error: "缺少空间 ID" }, { status: 400 });

  const project = await getOwnedProject(userId, projectId);
  if (!project) return NextResponse.json({ error: "空间不存在" }, { status: 404 });

  const store = await cookies();
  store.set(PROJECT_COOKIE, project.id, projectCookieOptions());

  await recordAudit({
    actorId: userId,
    action: "project.switch",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { projectId: project.id, name: project.name }
  });

  return NextResponse.json({ ok: true, project: { id: project.id, name: project.name } });
};