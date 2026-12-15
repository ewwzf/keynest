import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { residentialProxies } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { getOwnedProxy } from "@/lib/proxy-access";

// 线路快停：在可用 / 已停用之间切换（备用线路被停用后回到「可用」，与卡片按钮语义一致）
export const POST = async (request: Request, context: { params: Promise<{ id: string }> }) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const { id } = await context.params;
  const proxy = await getOwnedProxy(userId, id);
  if (!proxy) return NextResponse.json({ error: "线路不存在" }, { status: 404 });

  const projectId = await ensureDefaultProject(userId);
  const config = await getConfig(projectId);
  if (!config.residentialService) {
    return NextResponse.json({ error: "静态住宅服务已关闭，线路开关不可用" }, { status: 403 });
  }

  // 「已过期」的线路点开关也允许手动停用/恢复，状态由用户说了算；过期展示依然按到期时间判定
  const nextStatus = proxy.status === "disabled" ? "active" : "disabled";

  await db
    .update(residentialProxies)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(eq(residentialProxies.id, proxy.id));

  await recordAudit({
    actorId: userId,
    action: "residential.toggle",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: proxy.label, from: proxy.status, to: nextStatus }
  });

  return NextResponse.json({ status: nextStatus });
};