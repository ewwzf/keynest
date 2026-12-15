"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";

import {
  countryBadge,
  daysUntil,
  effectiveProxyStatus,
  PROXY_PROTOCOLS,
  PROXY_STATUSES,
  proxyEndpoint,
  proxyProtocolLabel,
  proxyStatusLabel,
  toDateInputValue
} from "@/lib/residential";
import type { ProxyProtocol, ResidentialProxyItem } from "@/lib/types";

import { Icon } from "./icons";
import { useToast } from "./use-toast";

const BADGE_COLORS = ["#7C9CFF", "#5FD0B6", "#FFC978", "#FF9BC4", "#8AB4F8", "#C29BFF", "#9EE06C"];

const badgeColor = (seed: string): string => {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return BADGE_COLORS[hash % BADGE_COLORS.length];
};

const statusTone = (status: string): string => {
  if (status === "active") return "on";
  if (status === "standby") return "info";
  if (status === "expired") return "warn";
  return "off";
};

type CheckResult = { ok: boolean; latencyMs: number | null; error?: string };

export function ResidentialView({
  initialProxies,
  initialServiceEnabled,
  defaultProtocol
}: {
  initialProxies: ResidentialProxyItem[];
  initialServiceEnabled: boolean;
  defaultProtocol: ProxyProtocol;
}) {
  const { notify, toast } = useToast();
  const [proxies, setProxies] = useState<ResidentialProxyItem[]>(initialProxies);
  const [serviceEnabled, setServiceEnabled] = useState(initialServiceEnabled);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ResidentialProxyItem | null>(null);

  // 已解密显示的密码（仅存在内存里，隐藏/刷新即丢）
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [checkResults, setCheckResults] = useState<Record<string, CheckResult>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/residential");
      if (!response.ok) return;
      const data = (await response.json()) as { proxies: ResidentialProxyItem[]; serviceEnabled: boolean };
      setProxies(data.proxies);
      setServiceEnabled(data.serviceEnabled);
      setRevealed({});
      window.dispatchEvent(new Event("keynest:refresh-sidebar"));
    } catch {
      // 静默失败：下次操作会再拉
    }
  }, []);

  const copyText = useCallback(
    async (text: string, message: string) => {
      try {
        await navigator.clipboard.writeText(text);
        notify(message);
      } catch {
        notify("复制失败，请手动选择复制");
      }
    },
    [notify]
  );

  const revealPassword = useCallback(async (id: string): Promise<string | null> => {
    try {
      const response = await fetch(`/api/residential/${id}/reveal`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { password?: string; error?: string } | null;
      if (!response.ok || typeof data?.password !== "string") {
        notify(data?.error ?? "查看失败");
        return null;
      }
      setRevealed((current) => ({ ...current, [id]: data.password as string }));
      return data.password;
    } catch {
      notify("网络异常");
      return null;
    }
  }, [notify]);

  const toggleReveal = useCallback(
    async (proxy: ResidentialProxyItem) => {
      if (revealed[proxy.id] !== undefined) {
        setRevealed((current) => {
          const next = { ...current };
          delete next[proxy.id];
          return next;
        });
        return;
      }
      await revealPassword(proxy.id);
    },
    [revealPassword, revealed]
  );

  const copyCredential = useCallback(
    async (proxy: ResidentialProxyItem) => {
      if (!serviceEnabled) return;
      let password = revealed[proxy.id];
      if (proxy.hasPassword && password === undefined) {
        const fetched = await revealPassword(proxy.id);
        if (fetched === null) return;
        password = fetched;
      }
      const auth = proxy.username
        ? `${encodeURIComponent(proxy.username)}${password !== undefined ? `:${encodeURIComponent(password)}` : ""}@`
        : "";
      await copyText(`${proxy.protocol}://${auth}${proxy.host}:${proxy.port}`, "已复制完整代理串（含账密）");
    },
    [copyText, revealPassword, revealed, serviceEnabled]
  );

  const toggleProxy = useCallback(
    async (proxy: ResidentialProxyItem) => {
      setBusy((current) => ({ ...current, [proxy.id]: true }));
      try {
        const response = await fetch(`/api/residential/${proxy.id}/toggle`, { method: "POST" });
        const data = (await response.json().catch(() => null)) as { status?: string; error?: string } | null;
        if (!response.ok || !data?.status) {
          notify(data?.error ?? "操作失败");
          return;
        }
        setProxies((current) =>
          current.map((item) => (item.id === proxy.id ? { ...item, status: data.status as string } : item))
        );
        notify(data.status === "disabled" ? "线路已停用" : "线路已启用");
      } catch {
        notify("网络异常");
      } finally {
        setBusy((current) => ({ ...current, [proxy.id]: false }));
      }
    },
    [notify]
  );

  const checkProxy = useCallback(
    async (proxy: ResidentialProxyItem) => {
      setBusy((current) => ({ ...current, [proxy.id]: true }));
      try {
        const response = await fetch(`/api/residential/${proxy.id}/check`, { method: "POST" });
        const data = (await response.json().catch(() => null)) as (CheckResult & { error?: string }) | null;
        if (!response.ok || !data) {
          notify(data?.error ?? "检测失败");
          return;
        }
        setCheckResults((current) => ({ ...current, [proxy.id]: data }));
      } catch {
        notify("网络异常");
      } finally {
        setBusy((current) => ({ ...current, [proxy.id]: false }));
      }
    },
    [notify]
  );

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (proxy: ResidentialProxyItem) => {
    setEditing(proxy);
    setDialogOpen(true);
  };

  const statusCounts = useMemo(() => {
    const result: Record<string, number> = { all: proxies.length, active: 0, standby: 0, disabled: 0, expired: 0 };
    for (const proxy of proxies) {
      const status = effectiveProxyStatus(proxy);
      result[status] = (result[status] ?? 0) + 1;
    }
    return result;
  }, [proxies]);

  const expiringSoon = useMemo(
    () =>
      proxies.filter((proxy) => {
        const days = daysUntil(proxy.expiresAt);
        return days !== null && days <= 30;
      }).length,
    [proxies]
  );

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return proxies.filter((proxy) => {
      if (statusFilter !== "all" && effectiveProxyStatus(proxy) !== statusFilter) return false;
      if (!keyword) return true;
      const haystack = [proxy.label, proxy.provider, proxy.country, proxy.city, proxy.host, String(proxy.port), ...proxy.tags]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [proxies, query, statusFilter]);

  const clearFilters = () => {
    setQuery("");
    setStatusFilter("all");
  };

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Residential</div>
          <h1 className="page-title">静态住宅</h1>
          <p className="page-sub">
            静态住宅代理线路的账密保险箱。密码与账号字段同一套 AES-256-GCM 加密，明文只在点「显示」的那一刻解密并写审计。
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-primary btn-lg" onClick={openCreate} disabled={!serviceEnabled}>
            <Icon name="plus" size={15} />
            添加住宅 IP
          </button>
        </div>
      </header>

      {!serviceEnabled ? (
        <div className="banner" role="status">
          <span className="banner-ico">
            <Icon name="power" size={16} />
          </span>
          <div className="banner-copy">
            <strong>静态住宅服务已关闭</strong>
            <span>线路列表只读展示。显示密码、复制账密、检测与启停都已停用，去「服务开关」可以重新开启。</span>
          </div>
          <Link href="/services" className="btn btn-sm">
            去服务开关
          </Link>
        </div>
      ) : null}

      <section className="stats" aria-label="静态住宅概览">
        <div className="stat" style={{ "--stat-dot": "#6e8bff" } as CSSProperties}>
          <span className="stat-label">线路总数</span>
          <span className="stat-value">{proxies.length}</span>
          <span className="stat-sub">静态住宅 IP 与代理入口</span>
        </div>
        <div className="stat" style={{ "--stat-dot": "#5fd0b6" } as CSSProperties}>
          <span className="stat-label">可用线路</span>
          <span className="stat-value">{statusCounts.active ?? 0}</span>
          <span className="stat-sub">
            备用 {statusCounts.standby ?? 0} · 已停用 {statusCounts.disabled ?? 0}
          </span>
        </div>
        <div className="stat" style={{ "--stat-dot": "#ffc978" } as CSSProperties}>
          <span className="stat-label">即将到期</span>
          <span className="stat-value">{expiringSoon}</span>
          <span className="stat-sub">30 天内到期或已过期</span>
        </div>
      </section>

      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={15} className="search-ico" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索名称、地区、主机、标签…"
            spellCheck={false}
            aria-label="搜索住宅线路"
          />
          {query ? (
            <button className="search-clear" title="清空搜索" onClick={() => setQuery("")}>
              <Icon name="x" size={12} />
            </button>
          ) : null}
        </div>

        <div className="pill-group" role="tablist" aria-label="按状态筛选">
          <button className="pill-btn" data-active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>
            全部 <span className="pill-num">{statusCounts.all}</span>
          </button>
          {PROXY_STATUSES.map((status) => (
            <button
              key={status}
              className="pill-btn"
              data-active={statusFilter === status}
              onClick={() => setStatusFilter(status)}
            >
              {proxyStatusLabel[status]} <span className="pill-num">{statusCounts[status] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        proxies.length === 0 ? (
          <div className="empty">
            <strong>还没有住宅线路</strong>
            <span>添加一条静态住宅 IP（host、端口、账密），之后可以随时检测连通性、复制代理串。</span>
            <button className="btn btn-sm btn-primary" onClick={openCreate} disabled={!serviceEnabled}>
              添加住宅 IP
            </button>
          </div>
        ) : (
          <div className="empty">
            <strong>没有匹配的线路</strong>
            <span>换个关键词，或清除当前的状态筛选。</span>
            <button className="btn btn-sm" onClick={clearFilters}>
              清除筛选
            </button>
          </div>
        )
      ) : (
        <div className="proxy-grid">
          {filtered.map((proxy, index) => {
            const status = effectiveProxyStatus(proxy);
            const badge = countryBadge(proxy.country, proxy.city);
            const days = daysUntil(proxy.expiresAt);
            const isBusy = Boolean(busy[proxy.id]);
            const check = checkResults[proxy.id];
            const passwordVisible = revealed[proxy.id] !== undefined;
            const metaParts = [proxy.provider, [proxy.country, proxy.city].filter(Boolean).join(" · ")].filter(Boolean);
            return (
              <article
                key={proxy.id}
                className="proxy-card"
                data-status={status}
                style={{ "--i": index } as CSSProperties}
              >
                <div className="proxy-head">
                  <span
                    className="proxy-badge"
                    style={badge ? ({ "--badge-bg": badgeColor(proxy.country ?? proxy.host) } as CSSProperties) : undefined}
                  >
                    {badge || <Icon name="globe" size={17} />}
                  </span>
                  <div className="proxy-id">
                    <div className="proxy-title" title={proxy.label}>
                      {proxy.label}
                    </div>
                    <div className="proxy-sub" title={metaParts.join(" · ")}>
                      {metaParts.length > 0 ? metaParts.join(" · ") : "未填写地区 / 服务商"}
                    </div>
                  </div>
                  <span className={`status-pill ${statusTone(status)}`}>{proxyStatusLabel[status] ?? status}</span>
                </div>

                <div className="proxy-addr">
                  <span className="proto">{proxyProtocolLabel[proxy.protocol] ?? proxy.protocol.toUpperCase()}</span>
                  <span className="addr" title={`${proxy.host}:${proxy.port}`}>
                    {proxy.host}:{proxy.port}
                  </span>
                  <button
                    className="icon-btn"
                    title="复制地址"
                    onClick={() => void copyText(proxyEndpoint(proxy.protocol, proxy.host, proxy.port), "已复制地址")}
                  >
                    <Icon name="copy" size={14} />
                  </button>
                </div>

                <div className="proxy-cred">
                  <span className="proxy-cred-label">账号</span>
                  <span className="proxy-cred-value mono">{proxy.username ?? "—"}</span>
                  <span className="proxy-cred-sep" />
                  <span className="proxy-cred-label">密码</span>
                  <span className="proxy-cred-value mono">
                    {proxy.hasPassword ? (passwordVisible ? revealed[proxy.id] : "••••••••") : "未保存"}
                  </span>
                  {proxy.hasPassword ? (
                    <button
                      className="link-btn"
                      onClick={() => void toggleReveal(proxy)}
                      disabled={!serviceEnabled}
                      title="查看明文会写一条审计"
                    >
                      {passwordVisible ? "隐藏" : "显示"}
                    </button>
                  ) : null}
                  {proxy.username || proxy.hasPassword ? (
                    <button
                      className="icon-btn"
                      title="复制完整代理串（含账密）"
                      onClick={() => void copyCredential(proxy)}
                      disabled={!serviceEnabled}
                    >
                      <Icon name="copy" size={14} />
                    </button>
                  ) : null}
                </div>

                {proxy.tags.length > 0 || proxy.expiresAt ? (
                  <div className="proxy-tags">
                    {proxy.tags.map((tag) => (
                      <span className="tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                    {proxy.expiresAt ? (
                      <span className="proxy-expiry" data-warn={days !== null && days <= 14}>
                        {days === null
                          ? "长期有效"
                          : days < 0
                            ? `已过期 ${Math.abs(days)} 天`
                            : days === 0
                              ? "今天到期"
                              : `${days} 天后到期`}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {proxy.note ? (
                  <div className="proxy-note" title={proxy.note}>
                    {proxy.note}
                  </div>
                ) : null}

                {check ? (
                  <div className="proxy-check" data-ok={check.ok}>
                    <span className="proxy-check-dot" />
                    {check.ok ? `端口可达 · ${check.latencyMs ?? 0} ms` : `不可达 · ${check.error ?? "未知错误"}`}
                  </div>
                ) : null}

                <div className="proxy-foot">
                  <button
                    className="btn btn-sm"
                    onClick={() => void checkProxy(proxy)}
                    disabled={isBusy || !serviceEnabled}
                    title="对 host:port 做一次 TCP 握手探测"
                  >
                    <Icon name="pulse" size={13} />
                    {isBusy ? "检测中…" : "检测"}
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => openEdit(proxy)}
                    disabled={!serviceEnabled}
                  >
                    <Icon name="edit" size={13} />
                    编辑
                  </button>
                  <span className="spacer" />
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => void toggleProxy(proxy)}
                    disabled={isBusy || !serviceEnabled}
                  >
                    {proxy.status === "disabled" ? "启用" : "停用"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <footer className="vault-foot">
        <span>
          <b>Proxy 账密</b> 以 AES-256-GCM 加密存储，AAD 绑定到 proxy:&lt;id&gt;，与账号字段密钥隔离
        </span>
        <span className="dim">检测只做 TCP 握手，能连上只代表 host:port 可达</span>
      </footer>

      {dialogOpen ? (
        <ProxyDialog
          proxy={editing}
          defaultProtocol={defaultProtocol}
          serviceEnabled={serviceEnabled}
          notify={notify}
          onClose={() => setDialogOpen(false)}
          onSaved={async (saved, created) => {
            setDialogOpen(false);
            notify(created ? "已添加线路" : "已保存修改");
            setCheckResults((current) => {
              const next = { ...current };
              delete next[saved.id];
              return next;
            });
            setProxies((current) => {
              const exists = current.some((item) => item.id === saved.id);
              return exists ? current.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...current];
            });
            await reload();
          }}
          onDeleted={async () => {
            setDialogOpen(false);
            notify("线路已删除");
            await reload();
          }}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </main>
  );
}

function ProxyDialog({
  proxy,
  defaultProtocol,
  serviceEnabled,
  notify,
  onClose,
  onSaved,
  onDeleted
}: {
  proxy: ResidentialProxyItem | null;
  defaultProtocol: ProxyProtocol;
  serviceEnabled: boolean;
  notify: (message: string) => void;
  onClose: () => void;
  onSaved: (item: ResidentialProxyItem, created: boolean) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
}) {
  const editing = Boolean(proxy);
  const initialProtocol = PROXY_PROTOCOLS.includes((proxy?.protocol ?? defaultProtocol) as ProxyProtocol)
    ? ((proxy?.protocol ?? defaultProtocol) as ProxyProtocol)
    : "socks5";

  const [label, setLabel] = useState(proxy?.label ?? "");
  const [provider, setProvider] = useState(proxy?.provider ?? "");
  const [country, setCountry] = useState(proxy?.country ?? "");
  const [city, setCity] = useState(proxy?.city ?? "");
  const [host, setHost] = useState(proxy?.host ?? "");
  const [port, setPort] = useState(proxy ? String(proxy.port) : "");
  const [protocol, setProtocol] = useState<ProxyProtocol>(initialProtocol);
  const [username, setUsername] = useState(proxy?.username ?? "");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState(proxy?.status === "disabled" ? "disabled" : proxy?.status === "standby" ? "standby" : "active");
  const [expiresAt, setExpiresAt] = useState(toDateInputValue(proxy?.expiresAt ?? null));
  const [note, setNote] = useState(proxy?.note ?? "");
  const [tags, setTags] = useState((proxy?.tags ?? []).join(", "));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!label.trim()) {
      setError("线路名称必填");
      return;
    }
    if (!host.trim()) {
      setError("主机地址必填");
      return;
    }
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setError("端口必须是 1–65535 的整数");
      return;
    }

    const body: Record<string, unknown> = {
      label: label.trim(),
      provider: provider.trim() || null,
      country: country.trim() || null,
      city: city.trim() || null,
      host: host.trim(),
      port: portNumber,
      protocol,
      username: username.trim() || null,
      status,
      expiresAt: expiresAt.trim() || null,
      note: note.trim() || null,
      tags: tags
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    };
    // 编辑时留空 = 保持原密码；新建时留空 = 不保存密码
    if (password.length > 0) body.password = password;

    setPending(true);
    try {
      const response = await fetch(editing ? `/api/residential/${proxy?.id}` : "/api/residential", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = (await response.json().catch(() => null)) as { proxy?: ResidentialProxyItem; error?: string } | null;
      if (!response.ok || !data?.proxy) {
        setError(data?.error ?? "保存失败");
        return;
      }
      await onSaved(data.proxy, !editing);
    } catch {
      setError("网络异常");
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    if (!proxy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      notify("再点一次「确认删除」才会真正删除");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/residential/${proxy.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? "删除失败");
        return;
      }
      await onDeleted();
    } catch {
      setError("网络异常");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="modal">
      <div className="overlay" onClick={onClose} />
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{editing ? "编辑住宅线路" : "添加住宅 IP"}</div>
            <div className="muted" style={{ fontSize: 12 }}>
              账密加密存储，保存后只在卡片上显示掩码
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="form-grid">
          <div className="full">
            <label className="lbl" htmlFor="proxy-label">
              线路名称
            </label>
            <input
              id="proxy-label"
              className="input"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="例如：US-LAX 静态住宅 01"
              autoFocus
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-provider">
              服务商
            </label>
            <input
              id="proxy-provider"
              className="input"
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              placeholder="例如：IPRoyal / 自建"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-tags">
              标签（逗号分隔）
            </label>
            <input
              id="proxy-tags"
              className="input"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="主力, 北美, 采集"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-country">
              国家 / 地区
            </label>
            <input
              id="proxy-country"
              className="input"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              placeholder="US / JP / 香港"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-city">
              城市
            </label>
            <input id="proxy-city" className="input" value={city} onChange={(event) => setCity(event.target.value)} placeholder="Los Angeles" />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-protocol">
              协议
            </label>
            <select
              id="proxy-protocol"
              className="select"
              value={protocol}
              onChange={(event) => setProtocol(event.target.value as ProxyProtocol)}
            >
              {PROXY_PROTOCOLS.map((item) => (
                <option key={item} value={item}>
                  {proxyProtocolLabel[item]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-status">
              状态
            </label>
            <select id="proxy-status" className="select" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="active">可用</option>
              <option value="standby">备用</option>
              <option value="disabled">已停用</option>
            </select>
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-host">
              主机
            </label>
            <input
              id="proxy-host"
              className="input mono"
              value={host}
              onChange={(event) => setHost(event.target.value)}
              placeholder="203.0.113.10 或 gate.example.com"
              spellCheck={false}
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-port">
              端口
            </label>
            <input
              id="proxy-port"
              className="input mono"
              inputMode="numeric"
              value={port}
              onChange={(event) => setPort(event.target.value.replace(/[^\d]/g, ""))}
              placeholder="1080"
              spellCheck={false}
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-username">
              账号
            </label>
            <input
              id="proxy-username"
              className="input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="代理用户名"
              autoComplete="off"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-password">
              密码
            </label>
            <input
              id="proxy-password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={editing ? (proxy?.hasPassword ? "留空保持原密码" : "未保存密码，可补填") : "代理密码（可留空）"}
              autoComplete="new-password"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="proxy-expires">
              到期日
            </label>
            <input
              id="proxy-expires"
              className="input"
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
            />
          </div>

          <div className="full">
            <label className="lbl" htmlFor="proxy-note">
              备注
            </label>
            <textarea
              id="proxy-note"
              className="textarea"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="用途、绑定账号、续费方式…"
            />
          </div>
        </div>

        {error ? <div className="auth-error">{error}</div> : null}

        <div className="form-foot">
          {editing ? (
            <button
              type="button"
              className={`btn btn-ghost ${confirmDelete ? "btn-danger" : ""}`}
              onClick={() => void remove()}
              disabled={pending}
              style={{ marginRight: "auto" }}
            >
              <Icon name="trash" size={14} />
              {confirmDelete ? "确认删除" : "删除"}
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending || (!editing && !serviceEnabled)}>
            {pending ? "保存中…" : editing ? "保存修改" : "添加线路"}
          </button>
        </div>
      </form>
    </div>
  );
}