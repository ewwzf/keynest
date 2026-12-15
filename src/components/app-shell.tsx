"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { CATEGORIES } from "@/lib/catalog";
import type { SidebarCounts } from "@/lib/types";

import { KeynestMark } from "./brand-logo";
import { CommandPalette } from "./command-palette";
import { Icon } from "./icons";

// 所有受保护页面共用的外壳：左侧毛玻璃侧栏 + 右侧内容区（children 自己渲染 <main className="main">）
export function AppShell({
  email,
  workspaceName,
  initialCounts,
  children
}: {
  email: string;
  workspaceName: string;
  initialCounts: SidebarCounts;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [counts, setCounts] = useState<SidebarCounts>(initialCounts);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // ⌘K / Ctrl+K 在任意页面打开命令面板（全局搜索 + 快捷操作 + 跳转）
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 每次服务端导航都会带新的 initialCounts，同步进来
  useEffect(() => {
    setCounts(initialCounts);
  }, [initialCounts]);

  const refreshCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/sidebar");
      if (!response.ok) return;
      const data = (await response.json()) as { counts?: SidebarCounts };
      if (data.counts) setCounts(data.counts);
    } catch {
      // 侧栏计数刷新失败不影响主流程
    }
  }, []);

  // 主区的 VaultApp 等组件在数据变动后广播这个事件，侧栏再拉一次计数
  useEffect(() => {
    const handler = () => void refreshCounts();
    window.addEventListener("keynest:refresh-sidebar", handler);
    return () => window.removeEventListener("keynest:refresh-sidebar", handler);
  }, [refreshCounts]);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const onAccounts = pathname === "/accounts";
  const urlCategory = searchParams.get("category");
  const urlFavorite = searchParams.get("favorite") === "1";
  const urlTag = searchParams.get("tag");

  const knownCategory = CATEGORIES.some((item) => item.id === urlCategory);
  const isAllAccounts = onAccounts && !urlFavorite && !urlTag && !knownCategory;
  const isFavorites = onAccounts && urlFavorite;

  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

  return (
    <div className="app">
      <aside className="side">
        <div className="side-brand">
          <KeynestMark size={34} />
          <div className="brand-copy">
            <div className="brand-name" title={workspaceName}>
              {workspaceName}
            </div>
            <div className="brand-sub">Private Vault</div>
          </div>
        </div>

        <button type="button" className="side-search" onClick={() => setPaletteOpen(true)} title="命令面板（⌘K）">
          <Icon name="search" size={14} />
          <span>搜索或跳转…</span>
          <span className="kbd">⌘K</span>
        </button>

        <Link href="/accounts?new=1" className="side-new" title="新建账号（快捷键 N）">
          <Icon name="plus" size={14} />
          <span>新建账号</span>
          <span className="kbd">N</span>
        </Link>

        <nav className="side-scroll" aria-label="主导航">
          <div className="side-label">保险箱</div>
          <Link className="side-item" data-active={isAllAccounts} href="/accounts">
            <span className="side-ico">
              <Icon name="grid" />
            </span>
            <span className="side-name">全部账号</span>
            <span className="side-count">{counts.all}</span>
          </Link>
          <Link className="side-item" data-active={isFavorites} href="/accounts?favorite=1">
            <span className="side-ico">
              <Icon name="star" filled={isFavorites} />
            </span>
            <span className="side-name">收藏</span>
            <span className="side-count">{counts.favorite}</span>
          </Link>
          <Link className="side-item" data-active={at("/residential")} href="/residential">
            <span className="side-ico">
              <Icon name="globe" />
            </span>
            <span className="side-name">静态住宅</span>
            <span className="side-count" data-zero={counts.residential === 0}>
              {counts.residential}
            </span>
          </Link>

          <div className="side-label">控制台</div>
          <Link className="side-item" data-active={at("/services")} href="/services">
            <span className="side-ico">
              <Icon name="power" />
            </span>
            <span className="side-name">服务开关</span>
          </Link>
          <Link className="side-item" data-active={at("/security")} href="/security">
            <span className="side-ico">
              <Icon name="shield" />
            </span>
            <span className="side-name">安全状态</span>
          </Link>
          <Link className="side-item" data-active={at("/servers")} href="/servers">
            <span className="side-ico">
              <Icon name="server" />
            </span>
            <span className="side-name">服务器概览</span>
          </Link>
          <Link className="side-item" data-active={at("/logs")} href="/logs">
            <span className="side-ico">
              <Icon name="clock" />
            </span>
            <span className="side-name">操作日志</span>
          </Link>
          <Link className="side-item" data-active={at("/config")} href="/config">
            <span className="side-ico">
              <Icon name="sliders" />
            </span>
            <span className="side-name">配置管理</span>
          </Link>

          <div className="side-label">分类</div>
          {CATEGORIES.map((item) => {
            const amount = counts.byCategory[item.id] ?? 0;
            return (
              <Link
                key={item.id}
                className="side-item"
                data-active={onAccounts && !urlFavorite && urlCategory === item.id}
                href={`/accounts?category=${item.id}`}
              >
                <span className="side-ico">
                  <span className="side-dot" style={{ color: item.accent }} />
                </span>
                <span className="side-name">{item.label}</span>
                <span className="side-count" data-zero={amount === 0}>
                  {amount}
                </span>
              </Link>
            );
          })}

          {counts.tags.length > 0 ? (
            <>
              <div className="side-label">标签</div>
              <div className="side-tags">
                {counts.tags.map((item) => (
                  <Link
                    key={item.tag}
                    className="side-tag"
                    data-active={onAccounts && urlTag === item.tag}
                    href={`/accounts?tag=${encodeURIComponent(item.tag)}`}
                    title={`按标签筛选：${item.tag}`}
                  >
                    {item.tag}
                    <span>{item.count}</span>
                  </Link>
                ))}
              </div>
            </>
          ) : null}
        </nav>

        <div className="side-foot">
          <Link href="/settings" className="side-item" data-active={at("/settings")}>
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

      {children}

      {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} /> : null}
    </div>
  );
}