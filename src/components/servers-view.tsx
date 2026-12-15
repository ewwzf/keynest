"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";

import { statusLabel, type AccountStatus } from "@/lib/catalog";
import { formatBytes, formatDateTime, formatUptime } from "@/lib/format";
import type { ServersOverview } from "@/lib/types";

import { Icon } from "./icons";

const statusTone = (status: string): string => {
  if (status === "active") return "on";
  if (status === "disabled") return "off";
  return "warn";
};

function Meter({ ratio, tone = "#6e8bff" }: { ratio: number; tone?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return (
    <div className="meter" aria-hidden="true">
      <span style={{ width: `${pct}%`, background: tone }} data-high={pct >= 92} />
    </div>
  );
}

export function ServersView() {
  const [data, setData] = useState<ServersOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/servers/overview")
      .then(async (response) => {
        if (!response.ok) throw new Error("加载失败");
        return (await response.json()) as ServersOverview;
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

  const runtime = data?.runtime;
  const database = data?.database;

  const systemUsed = runtime ? runtime.memory.total - runtime.memory.free : 0;
  const heapRatio = runtime && runtime.memory.heapTotal > 0 ? runtime.memory.heapUsed / runtime.memory.heapTotal : 0;

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Servers</div>
          <h1 className="page-title">服务器概览</h1>
          <p className="page-sub">
            当前实例的运行时、PostgreSQL 连接池与库表行数，以及保险箱里登记的服务器类账号。
          </p>
        </div>
        <div className="page-head-actions">
          <Link href="/accounts?category=server" className="btn btn-sm btn-ghost">
            查看服务器账号
          </Link>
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

      {data && runtime && database ? (
        <div className="stack">
          <section className="stats" aria-label="服务器概览">
            <div className="stat" style={{ "--stat-dot": "#5fd0b6" } as CSSProperties}>
              <span className="stat-label">进程运行时长</span>
              <span className="stat-value stat-value-sm">{formatUptime(runtime.uptimeSec)}</span>
              <span className="stat-sub">
                Node {runtime.node} · PID {runtime.pid}
              </span>
            </div>
            <div className="stat" style={{ "--stat-dot": "#6e8bff" } as CSSProperties}>
              <span className="stat-label">数据库大小</span>
              <span className="stat-value stat-value-sm">{formatBytes(database.sizeBytes)}</span>
              <span className="stat-sub">
                {database.name} · {database.version}
              </span>
            </div>
            <div className="stat" style={{ "--stat-dot": "#ffc978" } as CSSProperties}>
              <span className="stat-label">服务器类账号</span>
              <span className="stat-value">{data.serverAccounts.length}</span>
              <span className="stat-sub">category = server</span>
            </div>
          </section>

          <div className="cols-2">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">实例运行时</div>
                <span className="panel-ico">
                  <Icon name="server" size={15} />
                </span>
              </div>
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">Node 版本</span>
                  <span className="kv-val mono">{runtime.node}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">运行平台</span>
                  <span className="kv-val mono">
                    {runtime.platform} · {runtime.arch}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">进程 PID</span>
                  <span className="kv-val mono">{runtime.pid}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">NODE_ENV</span>
                  <span className="kv-val mono">{runtime.nodeEnv}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">CPU 核数</span>
                  <span className="kv-val">{runtime.cpuCores} 核</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">常驻内存 RSS</span>
                  <span className="kv-val">{formatBytes(runtime.memory.rss)}</span>
                </div>
                <div className="kv-row kv-meter-row">
                  <span className="kv-key">堆内存</span>
                  <span className="kv-val">
                    {formatBytes(runtime.memory.heapUsed)} / {formatBytes(runtime.memory.heapTotal)}
                  </span>
                  <Meter ratio={heapRatio} tone="#6e8bff" />
                </div>
                <div className="kv-row kv-meter-row">
                  <span className="kv-key">系统内存</span>
                  <span className="kv-val">
                    {formatBytes(systemUsed)} / {formatBytes(runtime.memory.total)}
                  </span>
                  <Meter ratio={runtime.memory.total > 0 ? systemUsed / runtime.memory.total : 0} tone="#5fd0b6" />
                </div>
              </div>
              <p className="panel-note">数据来自 Node process / os 模块，每次刷新页面重新采样。</p>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">数据库 PostgreSQL</div>
                <span className="panel-ico">
                  <Icon name="grid" size={15} />
                </span>
              </div>
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">版本</span>
                  <span className="kv-val mono">{database.version}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">当前库</span>
                  <span className="kv-val mono">{database.name}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">连接池</span>
                  <span className="kv-val">
                    总计 {database.pool.total} · 空闲 {database.pool.idle} · 等待 {database.pool.waiting}
                  </span>
                </div>
              </div>

              <div className="panel-sub-title" style={{ marginTop: 14 }}>
                库表行数
              </div>
              <div className="table-counts">
                {database.tables.map((table) => (
                  <div className="table-count-row" key={table.name}>
                    <span className="mono">{table.name}</span>
                    <span className="table-count-num">{table.rows.toLocaleString("zh-CN")}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="panel">
            <div className="panel-head">
              <div>
                <div className="panel-title">服务器类账号</div>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  保险箱里分类为「服务器」的账号（云主机、VPS、面板等），账密仍走加密字段存储。
                </div>
              </div>
              <Link href="/accounts?category=server" className="btn btn-sm btn-ghost">
                全部
              </Link>
            </div>

            {data.serverAccounts.length === 0 ? (
              <div className="quick-empty">
                还没有服务器类账号。
                <Link href="/accounts?category=server" className="link-btn">
                  去保险箱添加
                </Link>
              </div>
            ) : (
              <div className="server-list">
                {data.serverAccounts.map((account) => (
                  <Link className="server-row" href={`/accounts?category=server`} key={account.id}>
                    <span className="server-ico">
                      <Icon name="server" size={16} />
                    </span>
                    <div className="server-main">
                      <div className="server-title">{account.title}</div>
                      <div className="server-sub mono">{account.url ?? account.username ?? "未填写地址 / 账号"}</div>
                    </div>
                    <span className="server-meta">{account.fieldCount} 字段</span>
                    <span className="server-meta">{formatDateTime(account.updatedAt)}</span>
                    <span className={`status-pill ${statusTone(account.status)}`}>
                      {statusLabel[account.status as AccountStatus] ?? account.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}