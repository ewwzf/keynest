"use client";

import { useState } from "react";

import type { ProjectSummary } from "@/lib/projects";

import { Icon } from "./icons";

const formatDay = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
};

type DialogState =
  | { mode: "create"; name: string; description: string }
  | { mode: "edit"; id: string; name: string; description: string }
  | null;

export function SpacesView({
  activeId,
  initialProjects
}: {
  activeId: string;
  initialProjects: ProjectSummary[];
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>(initialProjects);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const totalAccounts = projects.reduce((sum, item) => sum + item.accountCount, 0);
  const totalProxies = projects.reduce((sum, item) => sum + item.proxyCount, 0);

  const switchTo = async (projectId: string) => {
    if (projectId === activeId || busyId) return;
    setBusyId(projectId);
    setError(null);
    try {
      const response = await fetch("/api/projects/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId })
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "切换失败");
        setBusyId(null);
        return;
      }
      window.location.assign("/accounts");
    } catch {
      setError("网络异常，切换失败");
      setBusyId(null);
    }
  };

  const submit = async () => {
    if (!dialog || busy) return;
    const name = dialog.name.trim();
    if (!name) {
      setError("请输入空间名称");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response =
        dialog.mode === "create"
          ? await fetch("/api/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name, description: dialog.description })
            })
          : await fetch(`/api/projects/${dialog.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name, description: dialog.description })
            });
      const data = (await response.json().catch(() => null)) as
        | { project?: ProjectSummary; error?: string }
        | null;
      if (!response.ok || !data?.project) {
        setError(data?.error ?? "保存失败");
        return;
      }
      if (dialog.mode === "create") {
        // 新建接口已经顺手把新空间设为活跃空间，直接进账号页开始用
        window.location.assign("/accounts");
        return;
      }
      const updated = data.project;
      setProjects((list) => list.map((item) => (item.id === updated.id ? updated : item)));
      setDialog(null);
      setNotice("空间信息已更新");
    } catch {
      setError("网络异常，保存失败");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (project: ProjectSummary) => {
    if (busyId) return;
    const tip =
      project.id === activeId
        ? `删除当前空间「${project.name}」？删除后会自动回到默认空间。`
        : `删除空间「${project.name}」？此操作不可恢复。`;
    if (!window.confirm(tip)) return;
    setBusyId(project.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "删除失败");
        setBusyId(null);
        return;
      }
      if (project.id === activeId) {
        window.location.assign("/spaces");
        return;
      }
      setProjects((list) => list.filter((item) => item.id !== project.id));
      setNotice(`已删除空间「${project.name}」`);
    } catch {
      setError("网络异常，删除失败");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Vault · Spaces</div>
          <h1 className="page-title">空间管理</h1>
          <p className="page-sub">
            把账号按用途拆进不同空间：工作中的 AI 账号、个人邮箱、测试环境互不干扰。每个空间有独立的账号列表、配置、住宅线路与备份。
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setError(null);
              setDialog({ mode: "create", name: "", description: "" });
            }}
          >
            <Icon name="plus" size={14} />
            新建空间
          </button>
        </div>
      </header>

      <div className="stack">
        {notice ? <div className="toast-inline">{notice}</div> : null}
        {error ? <div className="auth-error">{error}</div> : null}

        <section className="stats" aria-label="空间概览">
          <div className="stat" style={{ ["--stat-dot" as string]: "#6e8bff" }}>
            <span className="stat-label">空间数量</span>
            <span className="stat-value">{projects.length}</span>
            <span className="stat-sub">每个空间独立隔离数据与配置</span>
          </div>
          <div className="stat" style={{ ["--stat-dot" as string]: "#5fd0b6" }}>
            <span className="stat-label">全部账号</span>
            <span className="stat-value">{totalAccounts}</span>
            <span className="stat-sub">所有空间合计</span>
          </div>
          <div className="stat" style={{ ["--stat-dot" as string]: "#c9a6ff" }}>
            <span className="stat-label">住宅线路</span>
            <span className="stat-value">{totalProxies}</span>
            <span className="stat-sub">所有空间合计</span>
          </div>
        </section>

        <section className="spaces-grid" aria-label="空间列表">
          {projects.map((project) => {
            const active = project.id === activeId;
            return (
              <article className="space-card" data-active={active} key={project.id}>
                <div className="space-card-top">
                  <span className="space-glyph">
                    <Icon name="layers" size={18} />
                  </span>
                  {active ? (
                    <span className="space-badge">
                      <Icon name="check" size={11} />
                      当前空间
                    </span>
                  ) : (
                    <span className="space-badge space-badge-quiet">创建于 {formatDay(project.createdAt)}</span>
                  )}
                </div>

                <div className="space-card-name" title={project.name}>
                  {project.name}
                </div>
                <p className="space-card-desc">{project.description?.trim() ? project.description : "未填写描述"}</p>

                <div className="space-metrics">
                  <span className="space-metric">
                    <strong>{project.accountCount}</strong>
                    <span>账号</span>
                  </span>
                  <span className="space-metric">
                    <strong>{project.proxyCount}</strong>
                    <span>住宅线路</span>
                  </span>
                </div>

                <div className="space-card-foot">
                  {active ? (
                    <span className="space-active-note">正在使用</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={busyId !== null}
                      onClick={() => void switchTo(project.id)}
                    >
                      {busyId === project.id ? "切换中…" : "进入空间"}
                    </button>
                  )}
                  <div className="space-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      title="编辑名称与描述"
                      onClick={() => {
                        setError(null);
                        setDialog({
                          mode: "edit",
                          id: project.id,
                          name: project.name,
                          description: project.description ?? ""
                        });
                      }}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="删除空间"
                      disabled={busyId !== null}
                      onClick={() => void remove(project)}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}

          <button
            type="button"
            className="space-card space-card-new"
            onClick={() => {
              setError(null);
              setDialog({ mode: "create", name: "", description: "" });
            }}
          >
            <span className="space-new-plus">
              <Icon name="plus" size={20} />
            </span>
            <span className="space-new-title">新建空间</span>
            <span className="space-new-desc">按用途拆分账号，工作、个人、测试环境各用各的</span>
          </button>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div className="panel-title">空间是怎么隔离的</div>
            <span className="panel-ico">
              <Icon name="shield" size={15} />
            </span>
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">数据隔离</span>
              <span className="kv-val">账号、字段、版本快照、住宅线路与备份都按空间归属，切到别的空间看不到</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">配置隔离</span>
              <span className="kv-val">工作台名称、默认分类、会话时长、住宅服务开关等配置每个空间独立</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">当前空间</span>
              <span className="kv-val">记在 HttpOnly Cookie（kn_project）里，侧栏顶部可随时切换</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">删除规则</span>
              <span className="kv-val">至少保留一个空间；空间里还有账号或线路时不能直接删除</span>
            </div>
          </div>
        </section>
      </div>

      {dialog ? (
        <div className="modal">
          <div className="overlay" onClick={() => !busy && setDialog(null)} />
          <form
            className="modal-card modal-card-sm"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="modal-head">
              <div className="modal-head-main">
                <span className="space-glyph">
                  <Icon name="layers" size={18} />
                </span>
                <div>
                  <div className="modal-title">{dialog.mode === "create" ? "新建空间" : "编辑空间"}</div>
                  <div className="modal-sub">
                    {dialog.mode === "create"
                      ? "创建后会自动切换到新空间。"
                      : "修改名称或描述，不影响空间里的账号数据。"}
                  </div>
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDialog(null)} aria-label="关闭">
                <Icon name="x" size={15} />
              </button>
            </div>

            <div className="stack-sm">
              <div>
                <label className="lbl" htmlFor="space-name">
                  空间名称
                </label>
                <input
                  id="space-name"
                  className="input"
                  value={dialog.name}
                  maxLength={40}
                  autoFocus
                  placeholder="例如：工作空间 / 个人账号 / 测试环境"
                  onChange={(event) => setDialog({ ...dialog, name: event.target.value })}
                />
              </div>
              <div>
                <label className="lbl" htmlFor="space-desc">
                  描述（可选）
                </label>
                <input
                  id="space-desc"
                  className="input"
                  value={dialog.description}
                  maxLength={200}
                  placeholder="这个空间主要放什么账号"
                  onChange={(event) => setDialog({ ...dialog, description: event.target.value })}
                />
              </div>
              {error ? <div className="auth-error">{error}</div> : null}
            </div>

            <div className="form-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>
                取消
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy || !dialog.name.trim()}>
                {busy ? "保存中…" : dialog.mode === "create" ? "创建并进入" : "保存修改"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </main>
  );
}