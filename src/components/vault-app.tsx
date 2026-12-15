"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { CATEGORIES, categoryAccent, categoryLabel } from "@/lib/catalog";
import type { AccountCounts, AccountListItem, AuditRow } from "@/lib/types";

import { AccountDrawer } from "./account-drawer";
import { AccountDialog } from "./account-dialog";
import { Icon } from "./icons";

const EMPTY_COUNTS: AccountCounts = {
  all: 0,
  favorite: 0,
  byCategory: {},
  tags: [],
  fields: { total: 0, secret: 0 }
};

type SortKey = "recent" | "name" | "fields";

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
  const [counts, setCounts] = useState<AccountCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [category, setCategory] = useState("all");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("recent");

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
      if (tagFilter) params.set("tag", tagFilter);
      const response = await fetch(`/api/accounts?${params.toString()}`);
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error("加载失败");
      const data = (await response.json()) as { accounts: AccountListItem[]; counts?: AccountCounts };
      setRows(data.accounts);
      if (data.counts) setCounts(data.counts);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [category, debounced, favoriteOnly, router, tagFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  // ⌘K / Ctrl+K 聚焦搜索，非输入态按 / 也能搜；Esc 关闭浮层
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        Boolean(target) &&
        (target!.tagName === "INPUT" || target!.tagName === "TEXTAREA" || target!.tagName === "SELECT" || target!.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === "/" && !typing && !dialogOpen && !selectedId && !activityOpen) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        setDialogOpen(false);
        setActivityOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activityOpen, dialogOpen, selectedId]);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const viewAll = () => {
    setFavoriteOnly(false);
    setCategory("all");
  };
  const viewFavorites = () => {
    setFavoriteOnly(true);
    setCategory("all");
  };
  const viewCategory = (id: string) => {
    setFavoriteOnly(false);
    setCategory(id);
  };
  const clearFilters = () => {
    setCategory("all");
    setFavoriteOnly(false);
    setTagFilter(null);
    setQuery("");
    setDebounced("");
  };

  const isAll = !favoriteOnly && category === "all";
  const activeCategory = category !== "all" ? CATEGORIES.find((item) => item.id === category) ?? null : null;
  const title = favoriteOnly ? "收藏" : activeCategory ? activeCategory.label : "全部账号";
  const crumb = favoriteOnly ? "Favorites" : activeCategory ? activeCategory.id.toUpperCase() : "Overview";
  const subtitle = favoriteOnly
    ? "置顶的常用账号。点开卡片详情，点 ★ 可随时加入或移出收藏。"
    : activeCategory
      ? `${activeCategory.label}分类下的账号与密钥字段，全部加密存储。`
      : "所有账号与密钥的私人保险箱。明文只在点开显示的那一刻解密，每次查看都会留下审计记录。";

  const sortedRows = useMemo(() => {
    const list = [...rows];
    const favDiff = (a: AccountListItem, b: AccountListItem) => Number(b.favorite) - Number(a.favorite);
    if (sort === "name") {
      list.sort((a, b) => favDiff(a, b) || a.title.localeCompare(b.title, "zh-CN"));
    } else if (sort === "fields") {
      list.sort(
        (a, b) => favDiff(a, b) || b.fields.length - a.fields.length || a.title.localeCompare(b.title, "zh-CN")
      );
    } else {
      list.sort((a, b) => favDiff(a, b) || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }
    return list;
  }, [rows, sort]);

  const categoryKinds = useMemo(
    () => Object.values(counts.byCategory).filter((value) => value > 0).length,
    [counts.byCategory]
  );

  const viewParts = [favoriteOnly ? "收藏" : activeCategory ? activeCategory.label : "全部账号"];
  if (tagFilter) viewParts.push(`#${tagFilter}`);
  if (debounced) viewParts.push(`“${debounced}”`);
  const viewSummary = viewParts.join(" · ");

  return (
    <div className="app">
      <aside className="side">
        <div className="side-brand">
          <span className="brand-mark">K</span>
          <div>
            <div className="brand-name">Keynest</div>
            <div className="brand-sub">Private Vault</div>
          </div>
        </div>

        <nav className="side-scroll" aria-label="保险箱导航">
          <div className="side-label">保险箱</div>
          <button className="side-item" data-active={isAll} onClick={viewAll}>
            <span className="side-ico">
              <Icon name="grid" />
            </span>
            <span className="side-name">全部账号</span>
            <span className="side-count">{counts.all}</span>
          </button>
          <button className="side-item" data-active={favoriteOnly} onClick={viewFavorites}>
            <span className="side-ico">
              <Icon name="star" filled={favoriteOnly} />
            </span>
            <span className="side-name">收藏</span>
            <span className="side-count">{counts.favorite}</span>
          </button>
          <button className="side-item" onClick={() => setActivityOpen(true)}>
            <span className="side-ico">
              <Icon name="clock" />
            </span>
            <span className="side-name">审计记录</span>
          </button>

          <div className="side-label">分类</div>
          {CATEGORIES.map((item) => {
            const amount = counts.byCategory[item.id] ?? 0;
            return (
              <button
                key={item.id}
                className="side-item"
                data-active={!favoriteOnly && category === item.id}
                onClick={() => viewCategory(item.id)}
              >
                <span className="side-ico">
                  <span className="side-dot" style={{ color: item.accent }} />
                </span>
                <span className="side-name">{item.label}</span>
                <span className="side-count" data-zero={amount === 0}>
                  {amount}
                </span>
              </button>
            );
          })}

          {counts.tags.length > 0 ? (
            <>
              <div className="side-label">标签</div>
              <div className="side-tags">
                {counts.tags.map((item) => (
                  <button
                    key={item.tag}
                    className="side-tag"
                    data-active={tagFilter === item.tag}
                    onClick={() => setTagFilter(tagFilter === item.tag ? null : item.tag)}
                    title={`按标签筛选：${item.tag}`}
                  >
                    {item.tag}
                    <span>{item.count}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </nav>

        <div className="side-foot">
          <Link href="/settings" className="side-item">
            <span className="side-ico">
              <Icon name="sliders" />
            </span>
            <span className="side-name">设置与安全</span>
          </Link>
          <div className="side-user">
            <span className="side-user-dot" />
            <span className="side-user-email" title={email}>
              {email}
            </span>
            <button className="icon-btn" title="退出登录" onClick={() => void logout()}>
              <Icon name="logout" size={15} />
            </button>
          </div>
          <div className="side-note">
            <Icon name="lock" size={12} />
            AES-256-GCM 字段级加密
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="page-head">
          <div className="page-head-copy">
            <div className="eyebrow">Keynest Vault · {crumb}</div>
            <h1 className="page-title">{title}</h1>
            <p className="page-sub">{subtitle}</p>
          </div>
          <div className="page-head-actions">
            <button className="btn btn-primary btn-lg" onClick={() => setDialogOpen(true)}>
              <Icon name="plus" size={15} />
              新建账号
            </button>
          </div>
        </header>

        <section className="stats" aria-label="保险箱概览">
          <div className="stat" style={{ "--stat-dot": "#6e8bff" } as CSSProperties}>
            <span className="stat-label">账号总数</span>
            <span className="stat-value">{counts.all}</span>
            <span className="stat-sub">覆盖 {categoryKinds} 个分类</span>
          </div>
          <div className="stat" style={{ "--stat-dot": "#5fd0b6" } as CSSProperties}>
            <span className="stat-label">密钥字段</span>
            <span className="stat-value">{counts.fields.total}</span>
            <span className="stat-sub">{counts.fields.secret} 个敏感字段默认掩码</span>
          </div>
          <div className="stat" style={{ "--stat-dot": "#ffc978" } as CSSProperties}>
            <span className="stat-label">当前视图</span>
            <span className="stat-value">{loading && rows.length === 0 ? "…" : sortedRows.length}</span>
            <span className="stat-sub" title={viewSummary}>
              {viewSummary}
            </span>
          </div>
        </section>

        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={15} className="search-ico" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标题、账号、标签…"
              spellCheck={false}
              aria-label="搜索账号"
            />
            {query ? (
              <button
                className="search-clear"
                title="清空搜索"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                <Icon name="x" size={12} />
              </button>
            ) : (
              <span className="kbd">⌘K</span>
            )}
          </div>

          {tagFilter ? (
            <button className="filter-chip" onClick={() => setTagFilter(null)} title="清除标签筛选">
              <Icon name="tag" size={12} />
              {tagFilter}
              <Icon name="x" size={11} />
            </button>
          ) : null}

          <label className="sort">
            <span className="sort-label">排序</span>
            <select
              className="select select-sm"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              aria-label="排序方式"
            >
              <option value="recent">最近更新</option>
              <option value="name">名称 A–Z</option>
              <option value="fields">字段最多</option>
            </select>
          </label>
        </div>

        {error ? (
          <div className="empty">
            <strong>{error}</strong>
            <span>检查后端与数据库连接后重试</span>
          </div>
        ) : null}

        <div className="grid">
          {loading && rows.length === 0
            ? Array.from({ length: 8 }).map((_, index) => <div className="skeleton" key={index} />)
            : null}

          {!loading && sortedRows.length === 0 && !error ? (
            counts.all === 0 ? (
              <div className="empty">
                <strong>这里还是空的</strong>
                <span>从「新建账号」开始，先放一个 OpenAI 的 API Key 试试。</span>
              </div>
            ) : (
              <div className="empty">
                <strong>没有匹配的账号</strong>
                <span>换个关键词，或者清除当前的筛选条件。</span>
                <button className="btn btn-sm" onClick={clearFilters}>
                  清除筛选
                </button>
              </div>
            )
          ) : null}

          {sortedRows.map((row, index) => {
            const accent = categoryAccent(row.category);
            return (
              <button
                key={row.id}
                className="card"
                style={{ "--accent-line": accent, "--i": index } as CSSProperties}
                onPointerMove={(event) => {
                  // 让卡片高光跟随指针；只写 CSS 变量，不触发 React 重渲染
                  const rect = event.currentTarget.getBoundingClientRect();
                  event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
                  event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
                }}
                onClick={() => setSelectedId(row.id)}
              >
                <div className="card-head">
                  <span className="avatar" style={{ "--avatar-bg": `${accent}cc` } as CSSProperties}>
                    {row.title.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="card-id">
                    <div className="card-title">
                      {row.title}
                      {row.favorite ? (
                        <span className="star" title="已收藏">
                          <Icon name="star" size={12} filled />
                        </span>
                      ) : null}
                    </div>
                    <div className="card-sub">{row.username ?? row.url ?? "未填写账号"}</div>
                  </div>
                </div>

                {row.tags.length > 0 ? (
                  <div className="card-tags">
                    {row.tags.slice(0, 3).map((tag) => (
                      <span className="tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="card-foot">
                  <span className="card-cat">
                    <span className="chip-dot" style={{ color: accent }} />
                    {categoryLabel(row.category)}
                  </span>
                  <span className="card-meta">
                    {row.fields.length} 字段 · {relativeTime(row.updatedAt)}
                  </span>
                </div>
              </button>
            );
          })}

          {!error && (sortedRows.length > 0 || counts.all === 0) ? (
            <button
              className="card card-new"
              style={{ "--i": sortedRows.length } as CSSProperties}
              onClick={() => setDialogOpen(true)}
            >
              <span className="plus">
                <Icon name="plus" size={17} />
              </span>
              <span className="card-new-title">新建账号</span>
              <span className="card-new-sub">选分类，字段模板自动补齐</span>
            </button>
          ) : null}
        </div>

        <footer className="vault-foot">
          <span>
            <b>AES-256-GCM</b> 字段级加密 · 主密钥经 HKDF 按账号派生，库里只有密文
          </span>
          <span className="dim">⌘K 或 / 搜索 · 点卡片看详情 · 每次显示明文都会写审计</span>
        </footer>
      </main>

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
          <button className="icon-btn" onClick={onClose} title="关闭">
            <Icon name="x" size={15} />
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