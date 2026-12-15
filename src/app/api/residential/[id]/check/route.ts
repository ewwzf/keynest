import { connect } from "node:net";

import { NextResponse } from "next/server";

import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getOwnedProxy } from "@/lib/proxy-access";

const TIMEOUT_MS = 4000;

// 只做 TCP 握手探测：能连上说明 host:port 可达。不做 SOCKS 握手认证，
// 所以「绿」只代表端口通，不代表账密有效。
const tcpProbe = (host: string, port: number): Promise<{ ok: boolean; latencyMs: number | null; error?: string }> =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const socket = connect({ host, port });

    const finish = (result: { ok: boolean; latencyMs: number | null; error?: string }) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(TIMEOUT_MS);
    socket.once("connect", () => finish({ ok: true, latencyMs: Date.now() - startedAt }));
    socket.once("timeout", () => finish({ ok: false, latencyMs: null, error: `连接超时（${TIMEOUT_MS / 1000} 秒）` }));
    socket.once("error", (error: NodeJS.ErrnoException) =>
      finish({ ok: false, latencyMs: null, error: error.code ? `${error.code}` : error.message })
    );
  });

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

  const result = await tcpProbe(proxy.host, proxy.port);

  await recordAudit({
    actorId: userId,
    action: "residential.check",
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    metadata: { label: proxy.label, host: proxy.host, port: proxy.port, ok: result.ok, latencyMs: result.latencyMs }
  });

  return NextResponse.json(result);
};