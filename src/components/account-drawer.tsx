"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { CATEGORIES, categoryAccent, categoryLabel, statusLabel, type AccountStatus } from "@/lib/catalog";
import type { AccountDetail, AccountSnapshot, VersionSummary } from "@/lib/types";

import { AccountDialog } from "./account-dialog";
import { Icon } from "./icons";

const statusTone = (status: string): string => {
  if (status === "expiring") return "warn";
  if (status === "expired") return "danger";
  if (status === "disabled") return "off";
  return "on";
};

type Props = {
  accountId: string;
  onClose: () => void;
  onChanged: () => void;
  notify: (message: string) => void;
};

export function AccountDrawer({ accountId, onClose, onChanged, notify }: Props) {
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [versionOpen, setVersionOpen] = useState(false);
  const [activeVersion, setActiveVersion] = useState<
    (VersionSummary & { snapshot: AccountSnapshot }) | null
  >(null);
  const [versionBusy, setVersionBusy] = useState(false);
  const [snapRevealed, setSnapRevealed] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    },
    []
  );

  const flashCopied = (key: string) => {
    setCopiedKey(key);
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1600);
  };

  const load = useCallback(async () => {
    const response = await fetch(`/api/accounts/${accountId}`);
    if (!response.ok) {
      setLoading(false);
      return;
    }
    const data = (await response.json()) as { account: AccountDetail };
    setDetail(data.account);
    setLoading(false);
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  const reveal = async (key: string) => {
    setBusyKey(key);
    try {
      const response = await fetch(`/api/accounts/${accountId}/reveal`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keys: [key] })
      });
      if (!response.ok) {
        notify("解密失败");
        return;
      }
      const data = (await response.json()) as { values: Record<string, string> };
      if (data.values[key] !== undefined) {
        setRevealed((current) => ({ ...current, [key]: data.values[key] }));
      }
    } finally {
      setBusyKey(null);
    }
  };

  const hide = (key: string) => {
    setRevealed((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const copy = async (key: string) => {
    let value = revealed[key];
    if (value === undefined) {
      const response = await fetch(`/api/accounts/${accountId}/reveal`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keys: [key] })
      });
      if (!response.ok) {
        notify("复制失败");
        return;
      }
      const data = (await response.json()) as { values: Record<string, string> };
      value = data.values[key] ?? "";
    }
    await navigator.clipboard.writeText(value);
    flashCopied(key);
    notify("已复制到剪贴板");
  };

  const copyPlain = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      flashCopied(key);
      notify(key === "username" ? "已复制账号" : "已复制");
    } catch {
      notify("复制失败");
    }
  };

  const remove = async () => {
    if (!window.confirm("确认删除这个账号？记录会保留在审计里。")) return;
    const response = await fetch(`/api/accounts/${accountId}`, { method: "DELETE" });
    if (!response.ok) {
      notify("删除失败");
      return;
    }
    onChanged();
    onClose();
    notify("已删除");
  };

  const toggleFavorite = async () => {
    if (!detail) return;
    await fetch(`/api/accounts/${accountId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ favorite: !detail.favorite })
    });
    setDetail({ ...detail, favorite: !detail.favorite });
    onChanged();
  };

  const accent = detail ? categoryAccent(detail.category) : "#6e8bff";

  const loadVersions = async () => {
    setVersionOpen(true);
    setVersions(null);
    const response = await fetch(`/api/accounts/${accountId}/versions`);
    if (!response.ok) {
      notify("版本列表读取失败");
      setVersions([]);
      return;
    }
    const data = (await response.json()) as { versions: VersionSummary[] };
    setVersions(data.versions);
  };

  const openVersion = async (versionId: string) => {
    if (activeVersion?.id === versionId) {
      setActiveVersion(null);
      return;
    }
    setVersionBusy(true);
    try {
      const response = await fetch(`/api/accounts/${accountId}/versions/${versionId}`);
      if (!response.ok) {
        notify("版本快照读取失败");
        return;
      }
      const data = (await response.json()) as { version: VersionSummary & { snapshot: AccountSnapshot } };
      setActiveVersion(data.version);
    } finally {
      setVersionBusy(false);
    }
  };

  const restoreVersion = async (version: VersionSummary) => {
    if (!window.confirm(`恢复到 v${version.version}？当前状态会先存成一条新版本，随时能再回滚。`)) return;
    setVersionBusy(true);
    try {
      const response = await fetch(`/api/accounts/${accountId}/versions/${version.id}`, { method: "POST" });
      if (!response.ok) {
        notify("恢复失败");
        return;
      }
      setActiveVersion(null);
      setVersions(null);
      setVersionOpen(false);
      await load();
      onChanged();
      notify(`已恢复到 v${version.version}`);
    } finally {
      setVersionBusy(false);
    }
  };

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="账号详情">
        <div className="drawer-head">
          <span className="avatar" style={{ "--avatar-bg": `${accent}cc` } as CSSProperties}>
            {detail?.title.slice(0, 1).toUpperCase() ?? "·"}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="card-title" style={{ fontSize: 16 }}>
              {detail?.title ?? "加载中…"}
            </div>
            <div className="drawer-sub">
              {detail ? (
                <>
                  <span>{categoryLabel(detail.category)}</span>
                  <span className={`status-pill ${statusTone(detail.status)}`}>
                    {statusLabel[detail.status as AccountStatus] ?? detail.status}
                  </span>
                </>
              ) : null}
            </div>
          </div>
          <button
            className="icon-btn"
            onClick={toggleFavorite}
            title={detail?.favorite ? "取消收藏" : "收藏"}
            aria-label={detail?.favorite ? "取消收藏" : "收藏"}
            aria-pressed={detail?.favorite ?? false}
          >
            <span className={detail?.favorite ? "star" : "dim"}>
              <Icon name="star" size={15} filled={detail?.favorite ?? false} />
            </span>
          </button>
          <button className="icon-btn" onClick={onClose} title="关闭" aria-label="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="drawer-body">
          {loading ? <div className="muted">加载中…</div> : null}

          {detail ? (
            <>
              <div className="section-label">账号信息</div>
              <div className="field-row">
                <div className="field-info">
                  <div className="field-label">用户名 / 邮箱</div>
                  <div className="field-value">{detail.username ?? "—"}</div>
                </div>
                {detail.username ? (
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => void copyPlain("username", detail.username ?? "")}
                  >
                    <Icon name={copiedKey === "username" ? "check" : "copy"} size={13} />
                    {copiedKey === "username" ? "已复制" : "复制"}
                  </button>
                ) : null}
              </div>
              {detail.url ? (
                <div className="field-row">
                  <div className="field-info">
                    <div className="field-label">网址</div>
                    <div className="field-value">
                      <a href={detail.url} target="_blank" rel="noreferrer" style={{ color: "#9db4ff" }}>
                        {detail.url}
                      </a>
                    </div>
                  </div>
                  <a
                    className="icon-btn"
                    href={detail.url}
                    target="_blank"
                    rel="noreferrer"
                    title="在新标签页打开"
                    aria-label="在新标签页打开网址"
                  >
                    <Icon name="external" size={14} />
                  </a>
                </div>
              ) : null}

              <div className="section-label">密钥字段</div>
              {detail.fields.length === 0 ? <div className="muted">没有字段。</div> : null}
              {detail.fields.map((field) => {
                const isOpen = revealed[field.key] !== undefined;
                return (
                  <div className="field-row" key={field.key}>
                    <div className="field-info">
                      <div className="field-label">
                        {field.label ?? field.key}
                        {!field.isSecret ? <span className="badge badge-mint">非敏感</span> : null}
                        <span className="field-key">{field.key}</span>
                      </div>
                      <div className={`field-value ${isOpen ? "" : "masked"}`}>
                        {isOpen ? revealed[field.key] : "••••••••••"}
                      </div>
                    </div>
                    <button
                      className="btn btn-sm"
                      disabled={busyKey === field.key}
                      onClick={() => (isOpen ? hide(field.key) : void reveal(field.key))}
                    >
                      {busyKey === field.key ? "…" : isOpen ? "隐藏" : "显示"}
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      data-copied={copiedKey === field.key}
                      onClick={() => void copy(field.key)}
                    >
                      <Icon name={copiedKey === field.key ? "check" : "copy"} size={13} />
                      {copiedKey === field.key ? "已复制" : "复制"}
                    </button>
                  </div>
                );
              })}

              {detail.notes ? (
                <>
                  <div className="section-label">备注</div>
                  <div className="field-row">
                    <div className="field-value">{detail.notes}</div>
                  </div>
                </>
              ) : null}

              <div className="section-label">标签</div>
              <div className="card-tags">
                {detail.tags.length === 0 ? <span className="muted">无</span> : null}
                {detail.tags.map((tag) => (
                  <span className="tag" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>

              <div className="section-label">元信息</div>
              <div className="muted" style={{ fontSize: 12 }}>
                创建于 {new Date(detail.createdAt).toLocaleString("zh-CN")}
                <br />
                更新于 {new Date(detail.updatedAt).toLocaleString("zh-CN")}
              </div>

              <div className="section-label-row">
                <span className="section-label">版本历史</span>
                {versionOpen ? (
                  <button className="link-btn" onClick={() => void loadVersions()} disabled={versionBusy}>
                    刷新
                  </button>
                ) : null}
              </div>
              {!versionOpen ? (
                <button className="btn btn-sm" onClick={() => void loadVersions()}>
                  查看历史版本
                </button>
              ) : null}

              {versionOpen ? (
                <div className="version-list">
                  {versions === null ? <div className="muted">加载中…</div> : null}
                  {versions && versions.length === 0 ? <div className="muted">还没有历史版本。</div> : null}

                  {versions?.map((version, index) => (
                    <div className={`version-row ${activeVersion?.id === version.id ? "open" : ""}`} key={version.id}>
                      <button className="version-head" onClick={() => void openVersion(version.id)} disabled={versionBusy}>
                        <span className="version-tag">v{version.version}</span>
                        {index === 0 ? <span className="version-latest">当前</span> : null}
                        <span className="dim">{new Date(version.createdAt).toLocaleString("zh-CN")}</span>
                        <span className="version-actor">{version.actorEmail ?? "系统"}</span>
                      </button>

                      {activeVersion?.id === version.id ? (
                        <div className="version-body">
                          {(activeVersion.snapshot.fields ?? []).length === 0 ? (
                            <div className="muted">这个版本没有字段。</div>
                          ) : null}
                          {activeVersion.snapshot.title ||
                          activeVersion.snapshot.username ||
                          (activeVersion.snapshot.tags ?? []).length ? (
                            <div className="version-meta">
                              <span className="muted">快照</span>
                              <span>{activeVersion.snapshot.title ?? "—"}</span>
                              {activeVersion.snapshot.username ? (
                                <span className="dim">{activeVersion.snapshot.username}</span>
                              ) : null}
                              {(activeVersion.snapshot.tags ?? []).map((tag) => (
                                <span className="tag" key={tag}>
                                  {tag}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {(activeVersion.snapshot.fields ?? []).map((field) => {
                            const secret = field.isSecret !== false;
                            const shown = !secret || snapRevealed[field.key];
                            return (
                              <div className="version-field" key={field.key}>
                                <span className="version-field-key">
                                  {field.label ?? field.key}
                                  {secret ? null : <span className="badge badge-mint">非敏感</span>}
                                </span>
                                <span className="version-field-value">
                                  {field.value ? (shown ? field.value : "••••••••••") : "—"}
                                </span>
                                {secret && field.value ? (
                                  <button
                                    className="version-reveal"
                                    onClick={() =>
                                      setSnapRevealed((prev) => ({ ...prev, [field.key]: !prev[field.key] }))
                                    }
                                  >
                                    {shown ? "隐藏" : "显示"}
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                          {activeVersion.snapshot.fields &&
                          activeVersion.snapshot.fields.length !== detail.fields.length ? (
                            <div className="version-warning">
                              该快照有 {activeVersion.snapshot.fields.length} 个字段，当前账号 {detail.fields.length} 个，
                              恢复会用快照字段整体替换。
                            </div>
                          ) : null}
                          <div className="version-actions">
                            <span className="dim" style={{ fontSize: 11 }}>
                              打开快照已写审计
                            </span>
                            <button
                              className="btn btn-sm btn-primary"
                              onClick={() => void restoreVersion(version)}
                              disabled={versionBusy}
                            >
                              恢复到此版本
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="drawer-foot">
          <button className="btn btn-danger" onClick={remove}>
            <Icon name="trash" size={14} />
            删除
          </button>
          <button className="btn" onClick={() => setEditing(true)} disabled={!detail}>
            <Icon name="edit" size={14} />
            编辑
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </aside>

      {editing && detail ? (
        <AccountDialog
          account={detail}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
            onChanged();
            notify("已更新");
          }}
        />
      ) : null}
    </>
  );
}