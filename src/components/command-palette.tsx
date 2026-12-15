"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { CATEGORIES, categoryLabel } from "@/lib/catalog";

import { BrandLogo } from "./brand-logo";
import { Icon, type IconName } from "./icons";

type PaletteAccount = {
  id: string;
  title: string;
  category: string;
  username: string | null;
  url: string | null;
  tags: string[];
  favorite: boolean;
};

type FlatItem = {
  key: string;
  group: "账号" | "操作" | "跳转" | "分类";
  label: string;
  sub?: string;
  icon?: IconName;
  hint?: string;
  account?: PaletteAccount;
  category?: string;
  run: () => void;
};

const NAV_ITEMS: { label: string; href: string; icon: IconName }[] = [
  { label: "全部账号", href: "/accounts", icon: "grid" },
  { label: "收藏", href: "/accounts?favorite=1", icon: "star" },
  { label: "静态住宅", href: "/residential", icon: "globe" },
  { label: "服务开关", href: "/services", icon: "power" },
  { label: "安全状态", href: "/security", icon: "shield" },
  { label: "服务器概览", href: "/servers", icon: "server" },
  { label: "操作日志", href: "/logs", icon: "clock" },
  { label: "配置管理", href: "/config", icon: "sliders" },
  { label: "空间管理", href: "/spaces", icon: "layers" },
  { label: "设置与安全", href: "/settings", icon: "sliders" }
];

const GROUP_ORDER: FlatItem["group"][] = ["账号", "操作", "跳转", "分类"];

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState<PaletteAccount[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 每次打开都拉一份最新的账号清单；失败时保留上次结果
  useEffect(() => {
    let alive = true;
    fetch("/api/accounts")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("load failed"))))
      .then((data: { accounts?: PaletteAccount[] }) => {
        if (!alive) return;
        setAccounts(data.accounts ?? []);
        setLoadFailed(false);
      })
      .catch(() => {
        if (alive) setLoadFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const go = (href: string) => router.push(href);

  const items = useMemo<FlatItem[]>(() => {
    const raw = query.trim().toLowerCase();
    const tokens = raw.split(/\s+/).filter(Boolean);

    const matchedAccounts = (accounts ?? [])
      .map((account, index) => {
        const haystack = [account.title, account.username ?? "", account.url ?? "", account.tags.join(" "), categoryLabel(account.category)]
          .join(" ")
          .toLowerCase();
        if (tokens.length > 0 && !tokens.every((token) => haystack.includes(token))) return null;
        const title = account.title.toLowerCase();
        const score = raw ? (title.startsWith(raw) ? 0 : title.includes(raw) ? 1 : 2) : 0;
        return { account, index, score };
      })
      .filter((entry): entry is { account: PaletteAccount; index: number; score: number } => entry !== null)
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .slice(0, raw ? 8 : 6)
      .map<FlatItem>(({ account }) => ({
        key: `account:${account.id}`,
        group: "账号",
        label: account.title,
        sub: account.username ?? account.url ?? categoryLabel(account.category),
        account,
        category: account.category,
        run: () => go(`/accounts?open=${account.id}`)
      }));

    const actionSource: FlatItem[] = [
      {
        key: "action:new",
        group: "操作",
        label: "新建账号",
        sub: "选分类，字段模板自动补齐",
        icon: "plus",
        hint: "N",
        run: () => go("/accounts?new=1")
      },
      {
        key: "action:transfer",
        group: "操作",
        label: "导入 / 导出数据",
        sub: "CSV 导入 · 加密备份导出与恢复",
        icon: "database",
        run: () => go("/accounts?transfer=1")
      }
    ];
    const actions = actionSource.filter(
      (item) => tokens.length === 0 || tokens.every((token) => `${item.label} ${item.sub ?? ""}`.toLowerCase().includes(token))
    );

    const navs = NAV_ITEMS.filter((item) => tokens.length === 0 || tokens.every((token) => item.label.toLowerCase().includes(token))).map<FlatItem>((item) => ({
      key: `nav:${item.href}`,
      group: "跳转",
      label: item.label,
      icon: item.icon,
      run: () => go(item.href)
    }));

    // 分类跳转只在输入了关键词时出现，空搜索时列表保持精简
    const categories: FlatItem[] = raw
      ? CATEGORIES.filter((item) => tokens.every((token) => `${item.label} ${item.id}`.toLowerCase().includes(token))).map<FlatItem>(
          (item) => ({
            key: `category:${item.id}`,
            group: "分类",
            label: `筛选：${item.label}`,
            icon: "tag",
            category: item.id,
            run: () => go(`/accounts?category=${item.id}`)
          })
        )
      : [];

    return [...matchedAccounts, ...actions, ...navs, ...categories];
  }, [accounts, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active, items.length]);

  const execute = (item: FlatItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length > 0) setActive((current) => (current + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length > 0) setActive((current) => (current - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      execute(items[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Tab") {
      event.preventDefault();
      if (items.length > 0) setActive((current) => (current + (event.shiftKey ? -1 : 1) + items.length) % items.length);
    }
  };

  let flatIndex = 0;
  const grouped = GROUP_ORDER.map((group) => {
    const groupItems = items
      .map((item) => ({ item, index: flatIndex++ }))
      .filter(({ item }) => item.group === group);
    return { group, groupItems };
  }).filter(({ groupItems }) => groupItems.length > 0);

  const hasQuery = query.trim().length > 0;

  return (
    <div className="cmd-layer">
      <div className="overlay" onClick={onClose} />
      <div className="cmd" role="dialog" aria-modal="true" aria-label="命令面板">
        <div className="cmd-head">
          <Icon name="search" size={16} className="cmd-head-ico" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="搜索账号，或输入命令（新建、导入、安全…）"
            spellCheck={false}
            aria-label="搜索账号或命令"
            aria-controls="cmd-list"
            aria-activedescendant={items[active] ? `cmd-item-${active}` : undefined}
            autoComplete="off"
          />
          <span className="kbd">Esc</span>
        </div>

        <div className="cmd-list" id="cmd-list" role="listbox" ref={listRef}>
          {accounts === null && !loadFailed ? (
            <div className="cmd-empty">
              <span className="cmd-spinner" aria-hidden="true" />
              正在读取账号列表…
            </div>
          ) : null}

          {grouped.map(({ group, groupItems }) => (
            <div className="cmd-group" key={group}>
              <div className="cmd-group-label">{group}</div>
              {groupItems.map(({ item, index }) => (
                <button
                  type="button"
                  key={item.key}
                  id={`cmd-item-${index}`}
                  data-idx={index}
                  role="option"
                  aria-selected={index === active}
                  className="cmd-item"
                  data-active={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => execute(item)}
                >
                  {item.account ? (
                    <BrandLogo
                      title={item.account.title}
                      url={item.account.url}
                      username={item.account.username}
                      category={item.account.category}
                      size="sm"
                    />
                  ) : item.group === "分类" ? (
                    <span className="cmd-item-ico">
                      <span
                        className="chip-dot"
                        style={{ color: CATEGORIES.find((entry) => entry.id === item.category)?.accent }}
                      />
                    </span>
                  ) : (
                    <span className="cmd-item-ico">
                      <Icon name={item.icon ?? "plus"} size={15} />
                    </span>
                  )}
                  <span className="cmd-item-copy">
                    <span className="cmd-item-label">{item.label}</span>
                    {item.sub ? <span className="cmd-item-sub">{item.sub}</span> : null}
                  </span>
                  {item.account ? (
                    <span className="cmd-item-meta">
                      {item.account.favorite ? <Icon name="star" size={11} filled /> : null}
                      {categoryLabel(item.account.category)}
                    </span>
                  ) : null}
                  {item.hint ? <span className="kbd">{item.hint}</span> : null}
                  {index === active ? (
                    <span className="cmd-item-enter" aria-hidden="true">
                      ↵
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}

          {items.length === 0 && accounts !== null ? (
            <div className="cmd-empty">
              {hasQuery ? (
                <>
                  没有找到「{query.trim()}」相关的账号或命令
                  <span className="cmd-empty-sub">试试标题、用户名、标签，或「新建」「导入」「安全」</span>
                </>
              ) : (
                "还没有账号，按 N 新建一个"
              )}
            </div>
          ) : null}
        </div>

        <div className="cmd-foot">
          <span className="cmd-foot-item">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span>
            选择
          </span>
          <span className="cmd-foot-item">
            <span className="kbd">↵</span>
            打开
          </span>
          <span className="cmd-foot-item">
            <span className="kbd">Esc</span>
            关闭
          </span>
          <span className="cmd-foot-brand">
            <Icon name="lock" size={11} />
            本地加密保险箱
          </span>
        </div>
      </div>
    </div>
  );
}