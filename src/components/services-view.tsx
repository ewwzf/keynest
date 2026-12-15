"use client";

import Link from "next/link";
import { useCallback, useState, type CSSProperties } from "react";

import { effectiveProxyStatus, proxyEndpoint, proxyStatusLabel } from "@/lib/residential";
import type { ServiceState } from "@/lib/types";

import { Icon } from "./icons";
import { useToast } from "./use-toast";

export type QuickProxy = {
  id: string;
  label: string;
  host: string;
  port: number;
  protocol: string;
  status: string;
  expiresAt: string | null;
  country: string | null;
};

export function ServicesView({ initial, proxies: initialProxies }: { initial: ServiceState; proxies: QuickProxy[] }) {
  const { notify, toast } = useToast();
  const [state, setState] = useState<ServiceState>(initial);
  const [proxies, setProxies] = useState<QuickProxy[]>(initialProxies);
  const [pendingService, setPendingService] = useState(false);
  const [busyLine, setBusyLine] = useState<Record<string, boolean>>({});

  const toggleResidential = useCallback(async () => {
    const next = !state.residential;
    setPendingService(true);
    try {
      const response = await fetch("/api/services", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ residential: next })
      });
      const data = (await response.json().catch(() => null)) as { residential?: boolean; error?: string } | null;
      if (!response.ok || typeof data?.residential !== "boolean") {
        notify(data?.error ?? "切换失败");
        return;
      }
      setState((current) => ({ ...current, residential: data.residential as boolean }));
      notify(data.residential ? "静态住宅服务已开启" : "静态住宅服务已关闭");
    } catch {
      notify("网络异常");
    } finally {
      setPendingService(false);
    }
  }, [notify, state.residential]);

  const toggleLine = useCallback(
    async (proxy: QuickProxy) => {
      setBusyLine((current) => ({ ...current, [proxy.id]: true }));
      try {
        const response = await fetch(`/api/residential/${proxy.id}/toggle`, { method: "POST" });
        const data = (await response.json().catch(() => null)) as { status?: string; error?: string } | null;
        if (!response.ok || !data?.status) {
          notify(data?.error ?? "切换失败");
          return;
        }
        setProxies((current) =>
          current.map((item) => (item.id === proxy.id ? { ...item, status: data.status as string } : item))
        );
        setState((current) => {
          const before = effectiveProxyStatus(proxy);
          const after = data.status as string;
          const activeDelta = Number(after === "active") - Number(before === "active");
          const disabledDelta = Number(after === "disabled") - Number(before === "disabled");
          return {
            ...current,
            proxies: {
              ...current.proxies,
              active: Math.max(0, current.proxies.active + activeDelta),
              disabled: Math.max(0, current.proxies.disabled + disabledDelta)
            }
          };
        });
        notify(data.status === "disabled" ? "线路已停用" : "线路已启用");
      } catch {
        notify("网络异常");
      } finally {
        setBusyLine((current) => ({ ...current, [proxy.id]: false }));
      }
    },
    [notify]
  );

  const serviceOn = state.residential;

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Services</div>
          <h1 className="page-title">服务开关</h1>
          <p className="page-sub">
            控制台各服务的总开关与运行状态。可切换的开关会立刻生效并写审计；安全底线项常开、不提供关闭。
          </p>
        </div>
      </header>

      <div className="stack">
        <section className="stats" aria-label="服务状态概览">
          <div className="stat" style={{ "--stat-dot": serviceOn ? "#5fd0b6" : "#ff9b9b" } as CSSProperties}>
            <span className="stat-label">静态住宅服务</span>
            <span className="stat-value stat-value-sm">{serviceOn ? "运行中" : "已关闭"}</span>
            <span className="stat-sub">
              {state.proxies.total} 条线路 · 可用 {state.proxies.active} · 已停用 {state.proxies.disabled}
            </span>
          </div>
          <div className="stat" style={{ "--stat-dot": state.totpEnabled ? "#5fd0b6" : "#ffc978" } as CSSProperties}>
            <span className="stat-label">两步验证</span>
            <span className="stat-value stat-value-sm">{state.totpEnabled ? "已启用" : "未启用"}</span>
            <span className="stat-sub">
              {state.totpEnabled
                ? state.recoveryRemaining === null
                  ? "恢复码未生成"
                  : `恢复码剩余 ${state.recoveryRemaining} 个`
                : "登录只校验密码"}
            </span>
          </div>
          <div className="stat" style={{ "--stat-dot": "#6e8bff" } as CSSProperties}>
            <span className="stat-label">常开安全项</span>
            <span className="stat-value">2</span>
            <span className="stat-sub">字段级加密 · 明文访问审计（fail-closed）</span>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="panel-title">服务列表</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                开关状态保存在工作台配置（app_config），重启后依然生效。
              </div>
            </div>
          </div>

          <div className="service-list">
            <div className="service-row">
              <span className="service-ico">
                <Icon name="globe" size={17} />
              </span>
              <div className="service-body">
                <div className="service-title">
                  静态住宅服务
                  <span className={`status-pill ${serviceOn ? "on" : "off"}`}>{serviceOn ? "运行中" : "已关闭"}</span>
                </div>
                <p className="service-desc">
                  静态住宅代理线路的账密存储、明文查看、连通性检测与线路启停。关闭后「静态住宅」页变为只读，所有明文出口一律拒绝。
                </p>
                <div className="service-meta">
                  共 {state.proxies.total} 条线路 · 可用 {state.proxies.active} · 已停用 {state.proxies.disabled}
                </div>
              </div>
              <div className="service-side">
                <button
                  type="button"
                  role="switch"
                  aria-checked={serviceOn}
                  aria-label="静态住宅服务开关"
                  className="switch"
                  data-on={serviceOn}
                  disabled={pendingService}
                  onClick={() => void toggleResidential()}
                />
              </div>
            </div>

            <div className="service-row">
              <span className="service-ico">
                <Icon name="shield" size={17} />
              </span>
              <div className="service-body">
                <div className="service-title">
                  两步验证登录保护
                  <span className={`status-pill ${state.totpEnabled ? "on" : "warn"}`}>
                    {state.totpEnabled ? "已启用" : "未启用"}
                  </span>
                </div>
                <p className="service-desc">
                  密码之后再验证一次 6 位动态码（TOTP），并配套 10 个一次性恢复码。这个开关涉及密钥与恢复码，需要验证当前密码和验证码，请到「设置与安全」里操作。
                </p>
                <div className="service-meta">
                  {state.totpEnabled
                    ? state.recoveryRemaining === null
                      ? "验证器已绑定 · 恢复码未生成"
                      : `验证器已绑定 · 恢复码剩余 ${state.recoveryRemaining} 个`
                    : "当前登录只校验密码"}
                </div>
              </div>
              <div className="service-side">
                <Link href="/settings" className={`btn btn-sm ${state.totpEnabled ? "" : "btn-primary"}`}>
                  {state.totpEnabled ? "去设置管理" : "去启用"}
                </Link>
              </div>
            </div>

            <div className="service-row">
              <span className="service-ico">
                <Icon name="lock" size={17} />
              </span>
              <div className="service-body">
                <div className="service-title">
                  字段级加密
                  <span className="status-pill on">常开</span>
                </div>
                <p className="service-desc">
                  账号字段与住宅线路密码使用 AES-256-GCM 加密，密钥由 MASTER_KEY 经 HKDF-SHA256 按 account:&lt;id&gt; / proxy:&lt;id&gt; 派生，数据库里只有密文。
                </p>
                <div className="service-meta">不可关闭 · 密文格式 v1（版本字节 + IV + Tag + 密文）</div>
              </div>
              <div className="service-side">
                <span className="service-lock">
                  <Icon name="lock" size={14} />
                  只读
                </span>
              </div>
            </div>

            <div className="service-row">
              <span className="service-ico">
                <Icon name="pulse" size={17} />
              </span>
              <div className="service-body">
                <div className="service-title">
                  明文访问审计（fail-closed）
                  <span className="status-pill on">常开</span>
                </div>
                <p className="service-desc">
                  每次查看明文、查看历史版本、查看住宅账密都会写一条审计；审计写入失败时不返回明文。任何开关都不能绕过它。
                </p>
                <div className="service-meta">记录范围：账号字段 · 版本快照 · 住宅账密</div>
              </div>
              <div className="service-side">
                <span className="service-lock">
                  <Icon name="lock" size={14} />
                  只读
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="panel-title">线路快停</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                逐条停用 / 启用住宅线路，不用跳回列表页。静态住宅服务关闭时这里不可操作。
              </div>
            </div>
            <Link href="/residential" className="btn btn-sm btn-ghost">
              管理线路
            </Link>
          </div>

          {proxies.length === 0 ? (
            <div className="quick-empty">
              还没有住宅线路。
              <Link href="/residential" className="link-btn">
                去添加
              </Link>
            </div>
          ) : (
            <div className="quick-list">
              {proxies.map((proxy) => {
                const status = effectiveProxyStatus(proxy);
                const on = proxy.status !== "disabled";
                const busy = Boolean(busyLine[proxy.id]);
                return (
                  <div className="quick-row" key={proxy.id}>
                    <div className="quick-main">
                      <div className="quick-title">
                        {proxy.label}
                        <span
                          className={`status-pill ${
                            status === "active" ? "on" : status === "standby" ? "info" : status === "expired" ? "warn" : "off"
                          }`}
                        >
                          {proxyStatusLabel[status] ?? status}
                        </span>
                      </div>
                      <div className="quick-sub mono">
                        {proxyEndpoint(proxy.protocol, proxy.host, proxy.port)}
                        {proxy.country ? <span className="dim"> · {proxy.country}</span> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`${proxy.label} 线路开关`}
                      className="switch"
                      data-on={on}
                      disabled={!serviceOn || busy}
                      title={!serviceOn ? "静态住宅服务已关闭" : on ? "点击停用" : "点击启用"}
                      onClick={() => void toggleLine(proxy)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {toast ? <div className="toast">{toast}</div> : null}
    </main>
  );
}