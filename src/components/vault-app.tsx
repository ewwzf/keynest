"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { actionLabel } from "@/lib/audit-labels";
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

type VaultAppProps = {
  initialCategory?: string;
  initialFavorite?: boolean;
  initialTag?: string | null;
  initialSort?: SortKey;
  defaultCategory?: string;
};

export function VaultApp({
  initialCategory = "all",
  initialFavorite = false,
  initialTag = null,
  initialSort = "recent",
  defaultCategory = "ai"
}: VaultAppProps) {
  const router = useRouter();
  const [rows, setRows] = useState<AccountListItem[]>([]);
  const [counts, setCounts] = useState<AccountCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [favoriteOnly, setFavoriteOnly] = useState(initialFavorite);
  const [tagFilter, setTagFilter] = useState<string | null>(initialTag);
  const [sort, setSort] = useState<SortKey>(initialSort);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  // 侧栏/地址栏是筛选条件的来源：URL 变了，这里跟着同步
  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);
  useEffect(() => {
    setFavoriteOnly(initialFavorite);
  }, [initialFavorite]);
  useEffect(() => {
    setTagFilter(initialTag);
  }, [initialTag]);
  useEffect(() => {
    setSort(initialSort);
  }, [initialSort]);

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
      // 通知 AppShell 刷新侧栏分类/标签计数
      window.dispatchEvent(new Event("keynest:refresh-sidebar"));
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

  const clearFilters = () => {
    setCategory("all");
    setFavoriteOnly(false);
    setTagFilter(null);
    setQuery("");
    setDebounced("");
    if (initialCategory !== "all" || initialFavorite || initialTag) {
      router.replace("/accounts", { scroll: false });
    }
  };

  const clearTag = () => {
    setTagFilter(null);
    if (initialTag) {
      const params = new URLSearchParams();
      if (category !== "all") params.set("category", category);
      if (favoriteOnly) params.set("favorite", "1");
      const qs = params.toString();
      router.replace(qs ? `/accounts?${qs}` : "/accounts", { scroll: false });
    }
  };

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
    <>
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
            <button className="filter-chip" onClick={clearTag} title="清除标签筛选">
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
          defaultCategory={defaultCategory}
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
    </>
  );
}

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
                  {actionLabel(event.action)}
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