import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import {
  PROJECT_COOKIE,
  ProjectError,
  createProject,
  ensureDefaultProject,
  listProjects,
  projectCookieOptions
} from "@/lib/projects";

const createSchema = z.object({
  name: z.string().trim().min(1, "请输入空间名称").max(40, "空间名称最多 40 个字符"),
  description: z.string().trim().max(200, "描述最多 200 个字符").optional()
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

export const GET = async () => {
  const userId = await requireUserId();
  if (userId instanceof NextResponse) return userId;

  const [activeId, projects] = await Promise.all([ensureDefaultProject(userId), listProjects(userId)]);
  return NextResponse.json({ activeId, projects });
};

export const POST = async (request: Request) => {
  const userId = await requireUserId();
  if (userId instanceof NextResponse) return userId;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  try {
    const project = await createProject(userId, parsed.data.name, parsed.data.description ?? null);
    // 新建后直接切到新空间，用户马上就能往里加账号
    const store = await cookies();
    store.set(PROJECT_COOKIE, project.id, projectCookieOptions());
    await recordAudit({
      actorId: userId,
      action: "project.create",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      metadata: { projectId: project.id, name: project.name }
    });
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
};