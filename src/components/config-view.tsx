"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { CATEGORIES, categoryLabel } from "@/lib/catalog";
import { PROXY_PROTOCOLS, proxyProtocolLabel } from "@/lib/residential";
import type { AppConfig, ProxyProtocol, SortKey } from "@/lib/types";

import { Icon } from "./icons";

const SORT_LABEL: Record<SortKey, string> = {
  recent: "最近更新",
  name: "名称 A–Z",
  fields: "字段最多"
};

export function ConfigView({ initialConfig }: { initialConfig: AppConfig }) {
  const router = useRouter();
  const [saved, setSaved] = useState<AppConfig>(initialConfig);

  const [workspaceName, setWorkspaceName] = useState(initialConfig.workspaceName);
  const [defaultCategory, setDefaultCategory] = useState(initialConfig.defaultCategory);
  const [defaultSort, setDefaultSort] = useState<SortKey>(initialConfig.defaultSort);
  const [sessionHours, setSessionHours] = useState(String(initialConfig.sessionHours));
  const [defaultProtocol, setDefaultProtocol] = useState<ProxyProtocol>(initialConfig.defaultProxyProtocol);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const dirty = useMemo(
    () =>
      workspaceName.trim() !== saved.workspaceName ||
      defaultCategory !== saved.defaultCategory ||
      defaultSort !== saved.defaultSort ||
      Number(sessionHours) !== saved.sessionHours ||
      defaultProtocol !== saved.defaultProxyProtocol,
    [defaultCategory, defaultProtocol, defaultSort, saved, sessionHours, workspaceName]
  );

  const reset = () => {
    setWorkspaceName(saved.workspaceName);
    setDefaultCategory(saved.defaultCategory);
    setDefaultSort(saved.defaultSort);
    setSessionHours(String(saved.sessionHours));
    setDefaultProtocol(saved.defaultProxyProtocol);
    setError(null);
    setNotice(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const name = workspaceName.trim();
    if (!name) {
      setError("工作台名称不能为空");
      return;
    }
    if (name.length > 40) {
      setError("工作台名称最多 40 个字");
      return;
    }
    const hours = Number(sessionHours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      setError("会话有效期必须是 1–168 之间的整数小时");
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/config", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workspaceName: name,
          defaultCategory,
          defaultSort,
          sessionHours: hours,
          defaultProxyProtocol: defaultProtocol
        })
      });
      const data = (await response.json().catch(() => null)) as
        | { config?: AppConfig; changed?: string[]; error?: string }
        | null;
      if (!response.ok || !data?.config) {
        setError(data?.error ?? "保存失败");
        return;
      }
      setSaved(data.config);
      setWorkspaceName(data.config.workspaceName);
      setSessionHours(String(data.config.sessionHours));
      setNotice(data.changed && data.changed.length === 0 ? "配置没有变化" : "已保存，新的配置已生效");
      window.dispatchEvent(new Event("keynest:refresh-sidebar"));
      router.refresh();
    } catch {
      setError("网络异常");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Console · Configuration</div>
          <h1 className="page-title">配置管理</h1>
          <p className="page-sub">
            工作台级的默认行为：显示名称、新建账号的默认分类与排序、会话有效期、住宅代理默认协议。每次改动都会写审计。
          </p>
        </div>
      </header>

      <div className="cols-2 cols-config">
        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="panel-title">工作台配置</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                保存后立即生效；会话有效期只影响之后新签发的登录会话。
              </div>
            </div>
            {dirty ? <span className="status-pill warn">有未保存改动</span> : <span className="status-pill on">已同步</span>}
          </div>

          <form onSubmit={submit} style={{ marginTop: 16 }}>
            <div className="form-grid">
              <div className="full">
                <label className="lbl" htmlFor="cfg-name">
                  工作台名称
                </label>
                <input
                  id="cfg-name"
                  className="input"
                  value={workspaceName}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                  maxLength={40}
                  placeholder="Keynest"
                />
                <div className="hint">显示在侧栏品牌位与页面标题栏，最多 40 个字。</div>
              </div>

              <div>
                <label className="lbl" htmlFor="cfg-category">
                  新建账号默认分类
                </label>
                <select
                  id="cfg-category"
                  className="select"
                  value={defaultCategory}
                  onChange={(event) => setDefaultCategory(event.target.value)}
                >
                  {CATEGORIES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <div className="hint">打开「新建账号」弹窗时预先选中的分类与字段模板。</div>
              </div>

              <div>
                <label className="lbl" htmlFor="cfg-sort">
                  列表默认排序
                </label>
                <select
                  id="cfg-sort"
                  className="select"
                  value={defaultSort}
                  onChange={(event) => setDefaultSort(event.target.value as SortKey)}
                >
                  <option value="recent">最近更新</option>
                  <option value="name">名称 A–Z</option>
                  <option value="fields">字段最多</option>
                </select>
                <div className="hint">进入「全部账号」时的初始排序；页内切换排序不会改这里的值。</div>
              </div>

              <div>
                <label className="lbl" htmlFor="cfg-hours">
                  会话有效期（小时）
                </label>
                <input
                  id="cfg-hours"
                  className="input mono"
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  value={sessionHours}
                  onChange={(event) => setSessionHours(event.target.value)}
                />
                <div className="hint">
                  1–168 小时（最长 7 天）。改小之后，已登录的旧会话仍按原到期时间失效，重新登录才会用新时长。
                </div>
              </div>

              <div>
                <label className="lbl" htmlFor="cfg-protocol">
                  静态住宅默认协议
                </label>
                <select
                  id="cfg-protocol"
                  className="select"
                  value={defaultProtocol}
                  onChange={(event) => setDefaultProtocol(event.target.value as ProxyProtocol)}
                >
                  {PROXY_PROTOCOLS.map((item) => (
                    <option key={item} value={item}>
                      {proxyProtocolLabel[item]}
                    </option>
                  ))}
                </select>
                <div className="hint">「添加住宅 IP」弹窗里协议下拉框的默认选项。</div>
              </div>
            </div>

            {error ? <div className="auth-error">{error}</div> : null}
            {notice ? <div className="toast-inline">{notice}</div> : null}

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={reset} disabled={pending || !dirty}>
                还原
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending || !dirty}>
                {pending ? "保存中…" : "保存配置"}
              </button>
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div className="panel-title">当前生效值</div>
            <span className="panel-ico">
              <Icon name="sliders" size={15} />
            </span>
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">工作台名称</span>
              <span className="kv-val">{saved.workspaceName}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">默认分类</span>
              <span className="kv-val">{categoryLabel(saved.defaultCategory)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">默认排序</span>
              <span className="kv-val">{SORT_LABEL[saved.defaultSort]}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">会话有效期</span>
              <span className="kv-val">{saved.sessionHours} 小时</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">住宅默认协议</span>
              <span className="kv-val mono">{proxyProtocolLabel[saved.defaultProxyProtocol]}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">静态住宅服务</span>
              <span className={`status-pill ${saved.residentialService ? "on" : "off"}`}>
                {saved.residentialService ? "运行中" : "已关闭"}
              </span>
            </div>
          </div>
          <p className="panel-note">
            配置存放在 PostgreSQL 的 <code>app_config</code> 表（项目 + 键 → jsonb 值），读取时逐项校验并兜底到默认值；
            服务开关请在「服务开关」页切换，系统会写 <code>config.update</code> 审计。
          </p>
        </section>
      </div>
    </main>
  );
}