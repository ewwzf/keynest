import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import {
  PROJECT_COOKIE,
  ProjectError,
  deleteProject,
  ensureDefaultProject,
  getOwnedProject,
  projectCookieOptions,
  updateProject
} from "@/lib/projects";

type RouteContext = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1, "请输入空间名称").max(40, "空间名称最多 40 个字符").optional(),
  description: z.string().max(200, "描述最多 200 个字符").nullable().optional()
});

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });
const requireUserId = async (): Promise<string | NextResponse> => {
  try {
    return (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }
};

export const PATCH = async (request: Request, context: RouteContext) => {
  const userId = await requireUserId();
  if (userId instanceof NextResponse) return userId;

  const { id } = await context.params;
  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: body.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }
  if (body.data.name === undefined && body.data.description === undefined) {
    return NextResponse.json({ error: "没有需要更新的内容" }, { status: 400 });
  }

  try {
    const project = await updateProject(userId, id, body.data);
    await recordAudit({
      actorId: userId,
      action: "project.update",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata: { projectId: project.id, name: project.name }
    });
    return NextResponse.json({ project });
  } catch (error) {
    if (error instanceof ProjectError) {
      const status = error.message === "空间不存在" ? 404 : 409;
      return NextResponse.json({ error: error.message }, { status });
    }
    throw error;
  }
};

export const DELETE = async (request: Request, context: RouteContext) => {
  const userId = await requireUserId();
  if (userId instanceof NextResponse) return userId;

  const { id } = await context.params;
  // 先确认归属，顺便拿到删除前的活跃空间判断要不要清 cookie
  const owned = await getOwnedProject(userId, id);
  if (!owned) return NextResponse.json({ error: "空间不存在" }, { status: 404 });

  const wasActive = (await ensureDefaultProject(userId)) === owned.id;

  try {
    const removed = await deleteProject(userId, id);
    if (wasActive) {
      const store = await cookies();
      store.set(PROJECT_COOKIE, "", { ...projectCookieOptions(), maxAge: 0 });
    }
    await recordAudit({
      actorId: userId,
      action: "project.delete",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata: { projectId: owned.id, name: removed.name }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ProjectError) {
      const status = error.message === "空间不存在" ? 404 : 409;
      return NextResponse.json({ error: error.message }, { status });
    }
    throw error;
  }
};