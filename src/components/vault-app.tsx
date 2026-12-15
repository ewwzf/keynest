"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { CATEGORIES, categoryAccent, categoryLabel } from "@/lib/catalog";
import type { AccountListItem, AuditRow } from "@/lib/types";

import { AccountDrawer } from "./account-drawer";
import { AccountDialog } from "./account-dialog";

const relativeTime = (iso: string): string => {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
};

export function VaultApp({ email }: { email: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<AccountListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [category, setCategory] = useState("all");
  const [favoriteOnly, setFavoriteOnly] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debounced) params.set("q", debounced);
      if (category !== "all") params.set("category", category);
      if (favoriteOnly) params.set("favorite", "1");
      const response = await fetch(`/api/accounts?${params.toString()}`);
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error("加载失败");
      const data = (await response.json()) as { accounts: AccountListItem[] };
      setRows(data.accounts);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [category, debounced, favoriteOnly, router]);

  useEffect(() => {
    void load();
  }, [load]);

  // ⌘K / Ctrl+K 聚焦搜索，Esc 关闭浮层——这两个快捷键是肌肉记忆，缺了会觉得卡
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        setDialogOpen(false);
        setActivityOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const total = useMemo(() => rows.length, [rows]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">K</span>
          <div>
            <div className="brand-name">Keynest</div>
            <div className="brand-sub">vault</div>
          </div>
        </div>

        <div className="search">
          <span className="dim">⌕</span>
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索标题、账号、标签…"
            spellCheck={false}
          />
          <span className="kbd">⌘K</span>
        </div>

        <button className="btn" onClick={() => setActivityOpen(true)}>
          审计
        </button>
        <button className="btn btn-primary" onClick={() => setDialogOpen(true)}>
          + 新建
        </button>
        <Link href="/settings" className="icon-btn" title="设置">
          ⚙
        </Link>
        <button className="icon-btn" title={email} onClick={logout}>
          ⎋
        </button>
      </header>

      <div className="filters">
        <button className="chip" data-active={category === "all"} onClick={() => setCategory("all")}>
          全部
        </button>
        {CATEGORIES.map((item) => (
          <button
            key={item.id}
            className="chip"
            data-active={category === item.id}
            onClick={() => setCategory(item.id)}
          >
            <span className="chip-dot" style={{ background: item.accent }} />
            {item.label}
          </button>
        ))}
        <button className="chip" data-active={favoriteOnly} onClick={() => setFavoriteOnly((value) => !value)}>
          ★ 收藏
        </button>
        <span className="count">{loading ? "加载中…" : `${total} 条`}</span>
      </div>

      {error ? (
        <div className="empty">
          <strong>{error}</strong>
          <span>检查后端与数据库连接后重试</span>
        </div>
      ) : null}

      <div className="grid">
        {loading && rows.length === 0
          ? Array.from({ length: 6 }).map((_, index) => <div className="skeleton" key={index} />)
          : null}

        {!loading && rows.length === 0 && !error ? (
          <div className="empty">
            <strong>这里还是空的</strong>
            <span>从「+ 新建」开始，先放一个 OpenAI 的 API Key 试试。</span>
          </div>
        ) : null}

        {rows.map((row, index) => (
          <button
            key={row.id}
            className="card"
            style={{ "--accent-line": categoryAccent(row.category), "--i": index } as CSSProperties}
            onPointerMove={(event) => {
              // 让卡片高光跟随指针；只写 CSS 变量，不触发 React 重渲染
              const rect = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
              event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
            }}
            onClick={() => setSelectedId(row.id)}
          >
            <div className="card-head">
              <span
                className="avatar"
                style={{ "--avatar-bg": `${categoryAccent(row.category)}cc` } as CSSProperties}
              >
                {row.title.slice(0, 1).toUpperCase()}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="card-title">
                  {row.title} {row.favorite ? <span className="star">★</span> : null}
                </div>
                <div className="card-sub">{row.username ?? row.url ?? "未填写账号"}</div>
              </div>
            </div>

            <div className="card-meta">
              <span>{categoryLabel(row.category)}</span>
              <span className="dot" />
              <span>{row.fields.length} 个字段</span>
              <span className="dot" />
              <span>{relativeTime(row.updatedAt)}</span>
            </div>

            <div className="card-tags">
              {row.tags.slice(0, 3).map((tag) => (
                <span className="tag" key={tag}>
                  {tag}
                </span>
              ))}
            </div>
          </button>
        ))}

        <button className="card card-new" style={{ "--i": rows.length } as CSSProperties} onClick={() => setDialogOpen(true)}>
          <span className="plus">+</span>
          <span style={{ fontWeight: 560 }}>新建账号</span>
          <span className="dim" style={{ fontSize: 11.5 }}>
            选分类，字段模板自动补齐
          </span>
        </button>
      </div>

      <footer className="vault-foot">
        <span>
          <b>AES-256-GCM</b> 字段级加密 · 主密钥经 HKDF 按账号派生，库里只有密文
        </span>
        <span className="dim">⌘K 聚焦搜索 · 点卡片看详情 · 每次显示明文都会写审计</span>
      </footer>

      {selectedId ? (
        <AccountDrawer
          accountId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={() => void load()}
          notify={notify}
        />
      ) : null}

      {dialogOpen ? (
        <AccountDialog
          onClose={() => setDialogOpen(false)}
          onSaved={() => {
            setDialogOpen(false);
            void load();
            notify("已保存");
          }}
        />
      ) : null}

      {activityOpen ? <ActivityPanel onClose={() => setActivityOpen(false)} /> : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  "auth.login": "登录",
  "auth.logout": "登出",
  "auth.password_ok_totp_required": "密码通过 · 等待验证码",
  "auth.totp": "两步验证登录",
  "auth.totp_failed": "验证码错误",
  "auth.totp_recovery_used": "恢复码登录",
  "auth.totp_recovery_failed": "恢复码无效",
  "account.create": "新建账号",
  "account.update": "更新账号",
  "account.delete": "删除账号",
  "account.reveal": "查看字段",
  "account.version_view": "查看历史版本",
  "account.version_restore": "回滚到旧版本",
  "security.totp_begin": "开始绑定验证器",
  "security.totp_enabled": "启用两步验证",
  "security.totp_disabled": "关闭两步验证",
  "security.totp_disable_failed": "关闭两步失败",
  "security.recovery_codes_created": "生成恢复码",
  "security.recovery_codes_regenerated": "重新生成恢复码",
  "security.recovery_codes_failed": "恢复码操作失败"
};

function ActivityPanel({ onClose }: { onClose: () => void }) {
  const [events, setEvents] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/audit?limit=80")
      .then((response) => response.json())
      .then((data: { events: AuditRow[] }) => {
        if (alive) setEvents(data.events);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer">
        <div className="drawer-head">
          <div style={{ flex: 1 }}>
            <div className="modal-title">审计记录</div>
            <div className="muted" style={{ fontSize: 12 }}>
              谁在什么时候看了哪个字段，都在这里
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="drawer-body">
          {loading ? <div className="muted">加载中…</div> : null}
          {!loading && events.length === 0 ? <div className="muted">还没有记录。</div> : null}
          {events.map((event) => (
            <div className="field-row" key={event.id}>
              <div className="field-info">
                <div className="field-label">
                  {ACTION_LABEL[event.action] ?? event.action}
                  {event.fieldKey ? <span className="mono dim">· {event.fieldKey}</span> : null}
                </div>
                <div className="field-value" style={{ fontSize: 12 }}>
                  {event.accountTitle ?? event.actorEmail ?? "系统"}
                  <span className="dim"> · {new Date(event.createdAt).toLocaleString("zh-CN")}</span>
                </div>
              </div>
              <span className="dim mono" style={{ fontSize: 11 }}>
                {event.ip ?? ""}
              </span>
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}