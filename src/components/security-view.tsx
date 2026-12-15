"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { actionLabel, isRiskAction } from "@/lib/audit-labels";
import { formatDateTime } from "@/lib/format";
import type { SecurityEventRow, SecurityOverview } from "@/lib/types";

import { Icon } from "./icons";

const sessionLabel = (hours: number): string => {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${hours} 小时（${days} 天）`;
  }
  return `${hours} 小时`;
};

function EventList({ events, empty }: { events: SecurityEventRow[]; empty: string }) {
  if (events.length === 0) return <div className="quick-empty">{empty}</div>;
  return (
    <div className="event-list">
      {events.map((event) => {
        const risk = isRiskAction(event.action);
        return (
          <div className="event-row" key={event.id}>
            <span className="event-dot" data-risk={risk} />
            <div className="event-main">
              <span className="event-title">{actionLabel(event.action)}</span>
              <span className="event-time">{formatDateTime(event.createdAt)}</span>
            </div>
            <span className="event-ip mono">{event.ip ?? "—"}</span>
          </div>
        );
      })}
    </div>
  );
}

export function SecurityView() {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/security/overview")
      .then(async (response) => {
        if (!response.ok) throw new Error("加载失败");
        return (await response.json()) as SecurityOverview;
      })
      .then((payload) => {
        if (alive) setData(payload);
      })
      .catch((loadError) => {
        if (alive) setError(loadError instanceof Error ? loadError.message : "加载失败");
      });
    return () => {
      alive = false;
    };
  }, []);

  const user = data?.user;
  const totpEnabled = Boolean(user?.totpEnabled);
  const remaining = user?.recoveryRemaining;

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Security</div>
          <h1 className="page-title">安全状态</h1>
          <p className="page-sub">
            登录、会话、加密与审计的实时快照。这里的数字都来自数据库现算，不做缓存。
          </p>
        </div>
      </header>

      {error ? (
        <div className="empty">
          <strong>{error}</strong>
          <span>检查后端与数据库连接后重试</span>
        </div>
      ) : null}

      {!data && !error ? (
        <div className="stack">
          <div className="stats">
            {Array.from({ length: 3 }).map((_, index) => (
              <div className="skeleton skeleton-stat" key={index} />
            ))}
          </div>
          <div className="cols-2">
            <div className="skeleton skeleton-panel" />
            <div className="skeleton skeleton-panel" />
          </div>
        </div>
      ) : null}

      {data && user ? (
        <div className="stack">
          <section className="stats" aria-label="安全概览">
            <div className="stat" style={{ "--stat-dot": totpEnabled ? "#5fd0b6" : "#ffc978" } as CSSProperties}>
              <span className="stat-label">两步验证</span>
              <span className="stat-value stat-value-sm">{totpEnabled ? "已启用" : "未启用"}</span>
              <span className="stat-sub">TOTP · 6 位动态码</span>
            </div>
            <div
              className="stat"
              style={
                {
                  "--stat-dot":
                    remaining === null || remaining === undefined
                      ? "#9aa7bd"
                      : remaining > 2
                        ? "#6e8bff"
                        : remaining > 0
                          ? "#ffc978"
                          : "#ff9b9b"
                } as CSSProperties
              }
            >
              <span className="stat-label">恢复码剩余</span>
              <span className="stat-value">{remaining === null || remaining === undefined ? "—" : remaining}</span>
              <span className="stat-sub">
                {remaining === null || remaining === undefined
                  ? "未生成"
                  : remaining === 0
                    ? "已用完，建议立即重新生成"
                    : remaining <= 2
                      ? "余量偏低，建议重新生成"
                      : "一次性，用过即作废"}
              </span>
            </div>
            <div
              className="stat"
              style={{ "--stat-dot": data.risks.last24h > 0 ? "#ff9b9b" : "#5fd0b6" } as CSSProperties}
            >
              <span className="stat-label">24h 风险事件</span>
              <span className="stat-value">{data.risks.last24h}</span>
              <span className="stat-sub">7 天内共 {data.risks.last7d} 次（验证码 / 恢复码 / 关闭二步失败）</span>
            </div>
          </section>

          {totpEnabled && (user.recoveryUsedCount > 0 || (remaining !== null && remaining !== undefined && remaining <= 2)) ? (
            <div className="banner recovery-warning">
              <span className="banner-ico">
                <Icon name="alert" size={16} />
              </span>
              <div className="banner-copy">
                <strong>
                  {user.recoveryUsedCount > 0
                    ? `恢复码自上次生成以来已被使用 ${user.recoveryUsedCount} 次`
                    : `恢复码只剩 ${remaining ?? 0} 个`}
                </strong>
                <span>
                  {user.recoveryUsedCount > 0 && user.recoveryLastUsedAt
                    ? `最近一次使用：${formatDateTime(user.recoveryLastUsedAt)}。如果不是你本人操作，说明验证器可能已落入他人之手，建议立即重新生成恢复码。`
                    : "验证器一旦丢失将无法登录，请尽快在「设置与安全」里重新生成一组恢复码。"}
                </span>
              </div>
              <a className="btn btn-sm btn-primary" href="/settings#recovery">
                重新生成
              </a>
            </div>
          ) : null}

          <div className="cols-2">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">登录与会话</div>
                <span className="panel-ico">
                  <Icon name="shield" size={15} />
                </span>
              </div>
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">登录邮箱</span>
                  <span className="kv-val mono">{user.email}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">账号创建</span>
                  <span className="kv-val">{formatDateTime(user.createdAt)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">上次登录</span>
                  <span className="kv-val">{formatDateTime(user.lastLoginAt)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">会话有效期</span>
                  <span className="kv-val">
                    {sessionLabel(data.session.hours)}
                    <span className="dim"> · HttpOnly Cookie（kn_session）</span>
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">7 天内登录</span>
                  <span className="kv-val">{data.logins7d} 次</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">恢复码登录</span>
                  <span className="kv-val">
                    {data.recoveryUsed} 次（累计）
                    {user.recoveryUsedCount > 0 ? (
                      <span className="dim">
                        {" "}
                        · 本轮已用 {user.recoveryUsedCount} 次
                        {user.recoveryLastUsedAt ? `，最近 ${formatDateTime(user.recoveryLastUsedAt)}` : ""}
                      </span>
                    ) : null}
                  </span>
                </div>
              </div>
              <p className="panel-note">
                会话时长可在「配置管理」里调整（1–168 小时），新登录按新时长发放 Cookie；已签发的会话到期自然失效。
              </p>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">加密与审计</div>
                <span className="panel-ico">
                  <Icon name="lock" size={15} />
                </span>
              </div>
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">加密算法</span>
                  <span className="kv-val mono">{data.crypto.algorithm}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">密钥派生</span>
                  <span className="kv-val mono">{data.crypto.kdf}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">密文格式</span>
                  <span className="kv-val mono">{data.crypto.version}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">密钥隔离</span>
                  <span className="kv-val mono" style={{ fontSize: 11 }}>
                    {data.crypto.keySource}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">敏感字段</span>
                  <span className="kv-val">
                    {data.counts.fields.secret} / {data.counts.fields.total} 个字段默认掩码
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">数据规模</span>
                  <span className="kv-val">
                    {data.counts.accounts} 账号 · {data.counts.proxies} 线路 · {data.counts.versions} 快照 · {data.counts.audit} 审计
                  </span>
                </div>
              </div>
              <p className="panel-note">明文接口（reveal / version / 住宅账密）一律先写审计再返回，审计写失败就不返回明文。</p>
            </section>
          </div>

          <div className="cols-2">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">最近认证与安全事件</div>
                <span className="panel-ico">
                  <Icon name="pulse" size={15} />
                </span>
              </div>
              <EventList events={data.recentEvents} empty="还没有认证或安全事件。" />
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">最近登录记录</div>
                <span className="panel-ico">
                  <Icon name="clock" size={15} />
                </span>
              </div>
              <EventList events={data.recentLogins} empty="还没有登录记录。" />
            </section>
          </div>
        </div>
      ) : null}
    </main>
  );
}