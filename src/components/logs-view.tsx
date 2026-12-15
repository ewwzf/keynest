"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";

import { actionGroup, actionLabel, AUDIT_GROUPS, type AuditGroup } from "@/lib/audit-labels";
import { formatDateTime } from "@/lib/format";
import type { AuditRow, AuditStats } from "@/lib/types";

import { Icon } from "./icons";

const targetOf = (event: AuditRow): string => {
  if (event.accountTitle) return event.accountTitle;
  const meta = event.metadata;
  if (meta && typeof meta === "object") {
    const record = meta as Record<string, unknown>;
    if (typeof record.label === "string" && record.label) return record.label;
    if (typeof record.service === "string") return record.service === "residential" ? "静态住宅服务" : record.service;
    if (Array.isArray(record.keys) && record.keys.length > 0) return record.keys.join(", ");
  }
  return "—";
};

export function LogsView() {
  const [group, setGroup] = useState<"all" | AuditGroup>("all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [events, setEvents] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "200" });
      if (group !== "all") params.set("group", group);
      if (debounced) params.set("q", debounced);
      const response = await fetch(`/api/audit?${params.toString()}`);
      if (!response.ok) throw new Error("加载失败");
      const data = (await response.json()) as { events: AuditRow[]; total?: number; stats?: AuditStats };
      setEvents(data.events ?? []);
      setTotal(data.total ?? data.events?.length ?? 0);
      if (data.stats) setStats(data.stats);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [debounced, group, reloadTick]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Audit Logs</div>
          <h1 className="page-title">操作日志</h1>
          <p className="page-sub">
            谁在什么时候做了什么：登录、账号变更、明文查看、服务开关与配置改动，全部留痕。按时间倒序展示最近 200 条。
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-sm btn-ghost" onClick={() => setReloadTick((tick) => tick + 1)} disabled={loading}>
            <Icon name="pulse" size={14} />
            {loading ? "加载中…" : "刷新"}
          </button>
        </div>
      </header>

      <section className="stats" aria-label="日志概览">
        <div className="stat" style={{ "--stat-dot": "#6e8bff" } as CSSProperties}>
          <span className="stat-label">日志总数</span>
          <span className="stat-value">{stats ? stats.total.toLocaleString("zh-CN") : "…"}</span>
          <span className="stat-sub">全部审计事件</span>
        </div>
        <div className="stat" style={{ "--stat-dot": "#5fd0b6" } as CSSProperties}>
          <span className="stat-label">24h 操作</span>
          <span className="stat-value">{stats ? stats.day : "…"}</span>
          <span className="stat-sub">最近 24 小时写入的审计</span>
        </div>
        <div className="stat" style={{ "--stat-dot": "#ffc978" } as CSSProperties}>
          <span className="stat-label">明文访问</span>
          <span className="stat-value">{stats ? stats.reveals : "…"}</span>
          <span className="stat-sub">查看字段 · 住宅账密 · 历史版本</span>
        </div>
      </section>

      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={15} className="search-ico" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索动作、对象、IP、邮箱…"
            spellCheck={false}
            aria-label="搜索操作日志"
          />
          {query ? (
            <button className="search-clear" title="清空搜索" onClick={() => setQuery("")}>
              <Icon name="x" size={12} />
            </button>
          ) : null}
        </div>

        <div className="pill-group" role="tablist" aria-label="按分组筛选">
          {AUDIT_GROUPS.map((item) => (
            <button
              key={item.id}
              className="pill-btn"
              data-active={group === item.id}
              onClick={() => setGroup(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <section className="panel log-panel">
        <div className="panel-head">
          <div className="panel-title">
            事件流
            <span className="dim" style={{ fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
              当前筛选 {total} 条
            </span>
          </div>
        </div>

        {error ? (
          <div className="quick-empty">
            {error}，请检查后端后重试。
          </div>
        ) : null}

        {!error && loading && events.length === 0 ? (
          <div className="log-list">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="skeleton skeleton-row" key={index} />
            ))}
          </div>
        ) : null}

        {!error && !loading && events.length === 0 ? (
          <div className="quick-empty">没有符合条件的事件。换个分组或关键词试试。</div>
        ) : null}

        {events.length > 0 ? (
          <div className="log-list" data-loading={loading}>
            {events.map((event) => (
              <div className="log-row" key={event.id}>
                <span className="log-time mono">{formatDateTime(event.createdAt)}</span>
                <span className="log-action" data-group={actionGroup(event.action)}>
                  {actionLabel(event.action)}
                </span>
                <span className="log-target">
                  {targetOf(event)}
                  {event.fieldKey && event.action !== "account.reveal" ? (
                    <span className="mono dim"> · {event.fieldKey}</span>
                  ) : null}
                  {event.actorEmail ? <span className="dim"> · {event.actorEmail}</span> : null}
                </span>
                <span className="log-ip mono">{event.ip ?? "—"}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <footer className="vault-foot">
        <span>
          <b>只追加</b> 审计事件写入失败会让对应的敏感操作直接失败（fail-closed）
        </span>
        <span className="dim">完整筛选在 /logs · 顶部抽屉里仍可快速看最近 80 条</span>
      </footer>
    </main>
  );
}