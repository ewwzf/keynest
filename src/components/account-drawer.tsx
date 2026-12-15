"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";

import { CATEGORIES, categoryAccent, categoryLabel, statusLabel, type AccountStatus } from "@/lib/catalog";
import type { AccountDetail } from "@/lib/types";

import { AccountDialog } from "./account-dialog";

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
    notify("已复制到剪贴板");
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
            <div className="muted" style={{ fontSize: 12 }}>
              {detail ? `${categoryLabel(detail.category)} · ${statusLabel[detail.status as AccountStatus] ?? detail.status}` : ""}
            </div>
          </div>
          <button className="icon-btn" onClick={toggleFavorite} title="收藏">
            <span className={detail?.favorite ? "star" : "dim"}>★</span>
          </button>
          <button className="icon-btn" onClick={onClose} title="关闭">
            ✕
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
                        <span className="mono dim" style={{ fontSize: 10.5 }}>
                          {field.key}
                        </span>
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
                    <button className="btn btn-sm btn-ghost" onClick={() => void copy(field.key)}>
                      复制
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
            </>
          ) : null}
        </div>

        <div className="drawer-foot">
          <button className="btn btn-danger" onClick={remove}>
            删除
          </button>
          <button className="btn" onClick={() => setEditing(true)} disabled={!detail}>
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