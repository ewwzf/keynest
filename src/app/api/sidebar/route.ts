import { NextResponse } from "next/server";

import { requireUser, UnauthorizedError } from "@/lib/auth";
import { ensureDefaultProject } from "@/lib/projects";
import { getSidebarCounts } from "@/lib/sidebar";

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const counts = await getSidebarCounts(projectId);
  return NextResponse.json({ counts });
};