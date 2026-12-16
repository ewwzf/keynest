"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { CATEGORIES } from "@/lib/catalog";
import type { ShellContext } from "@/lib/sidebar";
import type { SidebarCounts } from "@/lib/types";

import { KeynestMark } from "./brand-logo";
import { CommandPalette } from "./command-palette";
import { Icon } from "./icons";

const formatWhen = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "最近";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// 所有受保护页面共用的外壳：左侧毛玻璃侧栏 + 右侧内容区（children 自己渲染 <main className="main">）
export function AppShell({
  email,
  shell,
  children
}: {
  email: string;
  shell: ShellContext;
  children: ReactNode;
}) {
  const { workspaceName } = shell.config;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [counts, setCounts] = useState<SidebarCounts>(shell.counts);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // 空间切换器
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [spaceError, setSpaceError] = useState<string | null>(null);
  const spaceRef = useRef<HTMLDivElement>(null);

  // 恢复码提醒条：服务端算好传进来，点「知道了」后本地隐藏并发请求写标记
  const [alertVisible, setAlertVisible] = useState(Boolean(shell.recoveryAlert));
  const [alertBusy, setAlertBusy] = useState(false);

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
    setCounts(shell.counts);
  }, [shell.counts]);

  // 换了页面 / 切了空间后，提醒条以最新服务端状态为准
  useEffect(() => {
    setAlertVisible(Boolean(shell.recoveryAlert));
  }, [shell.recoveryAlert]);

  // 点空白处收起空间菜单
  useEffect(() => {
    if (!spaceOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (spaceRef.current && !spaceRef.current.contains(event.target as Node)) setSpaceOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [spaceOpen]);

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

  const switchProject = async (projectId: string) => {
    if (projectId === shell.projectId || switching) {
      setSpaceOpen(false);
      return;
    }
    setSwitching(projectId);
    setSpaceError(null);
    try {
      const response = await fetch("/api/projects/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId })
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setSpaceError(data?.error ?? "切换失败，请稍后再试");
        setSwitching(null);
        return;
      }
      // 整页刷新：服务端组件、列表、计数全部按新空间重来
      window.location.reload();
    } catch {
      setSpaceError("网络异常，切换失败");
      setSwitching(null);
    }
  };

  const dismissRecoveryAlert = async () => {
    if (alertBusy) return;
    setAlertBusy(true);
    try {
      await fetch("/api/security/recovery-alert", { method: "POST" });
      setAlertVisible(false);
    } finally {
      setAlertBusy(false);
    }
  };

  const onAccounts = pathname === "/accounts";
  const urlCategory = searchParams.get("category");
  const urlFavorite = searchParams.get("favorite") === "1";
  const urlTag = searchParams.get("tag");

  const knownCategory = CATEGORIES.some((item) => item.id === urlCategory);
  const isAllAccounts = onAccounts && !urlFavorite && !urlTag && !knownCategory;
  const isFavorites = onAccounts && urlFavorite;

  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const alert = shell.recoveryAlert;
  const alertUsed = Boolean(alert && alert.usedCount > 0 && alert.lastUsedAt);

  return (
    <div className="app">
      <aside className="side">
        <div className="side-brand" ref={spaceRef}>
          <KeynestMark size={34} />
          <div className="brand-copy">
            <div className="brand-name" title={workspaceName}>
              {workspaceName}
            </div>
            <button
              type="button"
              className="brand-space"
              aria-expanded={spaceOpen}
              aria-haspopup="menu"
              title="切换空间"
              onClick={() => setSpaceOpen((value) => !value)}
            >
              <span className="brand-space-name">{shell.projectName}</span>
              <Icon name="chevron" size={12} />
            </button>
          </div>

          {spaceOpen ? (
            <div className="space-menu" role="menu">
              <div className="space-menu-label">我的空间</div>
              <div className="space-menu-list">
                {shell.projects.map((project) => {
                  const active = project.id === shell.projectId;
                  return (
                    <button
                      key={project.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className="space-menu-item"
                      data-active={active}
                      disabled={switching !== null}
                      onClick={() => void switchProject(project.id)}
                    >
                      <span className="space-menu-mark">{active ? <Icon name="check" size={13} /> : null}</span>
                      <span className="space-menu-copy">
                        <span className="space-menu-name">{project.name}</span>
                        <span className="space-menu-meta">
                          {project.accountCount} 账号 · {project.proxyCount} 线路
                        </span>
                      </span>
                      {switching === project.id ? <span className="space-menu-wait">切换中</span> : null}
                    </button>
                  );
                })}
              </div>
              {spaceError ? <div className="space-menu-err">{spaceError}</div> : null}
              <Link href="/spaces" className="space-menu-foot" onClick={() => setSpaceOpen(false)}>
                <Icon name="layers" size={13} />
                管理空间
              </Link>
            </div>
          ) : null}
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
          <Link className="side-item" data-active={at("/spaces")} href="/spaces">
            <span className="side-ico">
              <Icon name="layers" />
            </span>
            <span className="side-name">空间管理</span>
            <span className="side-count">{shell.projects.length}</span>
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
          <a
            className="side-source"
            href="https://github.com/ewwzf/keynest"
            target="_blank"
            rel="noreferrer"
          >
            源码 · AGPL-3.0
          </a>
        </div>
      </aside>

      {children}

      {alert && alertVisible ? (
        <div className="recovery-alert" role="alert">
          <span className="recovery-alert-ico">
            <Icon name="alert" size={16} />
          </span>
          <div className="recovery-alert-copy">
            <strong>
              {alertUsed
                ? `恢复码在 ${formatWhen(alert.lastUsedAt!)} 被使用过`
                : `恢复码只剩 ${alert.remaining ?? 0} 个`}
            </strong>
            <span>
              {alertUsed
                ? `累计使用 ${alert.usedCount} 次${alert.remaining !== null ? `，剩余 ${alert.remaining} 个` : ""}。如果不是你本人操作，说明验证器可能已丢失，请立即重新生成恢复码。`
                : "余量偏低，一旦验证器丢失将无法找回账号，建议重新生成一组新的恢复码。"}
            </span>
          </div>
          <Link href="/settings#recovery" className="btn btn-sm btn-ghost recovery-alert-btn">
            重新生成
          </Link>
          <button
            type="button"
            className="recovery-alert-close"
            title="知道了，不再提示"
            disabled={alertBusy}
            onClick={() => void dismissRecoveryAlert()}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ) : null}

      {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} /> : null}
    </div>
  );
}