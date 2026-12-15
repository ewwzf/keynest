import { NextResponse } from "next/server";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { decryptValue } from "@/lib/crypto";
import { ensureDefaultProject } from "@/lib/projects";
import { getOwnedProxy } from "@/lib/proxy-access";
import { PROXY_PASSWORD_FIELD, proxyAadId } from "@/lib/residential";

// 住宅线路的明文密码只有这一个出口：鉴权 → 归属 → 服务开关 → 解密 → 写审计 → 返回。
// 审计写失败就不返回明文（fail closed），与账号字段 reveal 同一套规则。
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
    return NextResponse.json({ error: "静态住宅服务已关闭，无法查看账密" }, { status: 403 });
  }

  if (!proxy.passwordCipher) {
    return NextResponse.json({ error: "这条线路没有保存密码" }, { status: 404 });
  }

  const password = decryptValue(proxy.passwordCipher, proxyAadId(proxy.id), PROXY_PASSWORD_FIELD);

  await recordAudit({
    actorId: userId,
    action: "residential.reveal",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: proxy.label, host: proxy.host, port: proxy.port }
  });

  return NextResponse.json({ password });
};