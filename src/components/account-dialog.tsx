"use client";

import { useMemo, useState, type FormEvent } from "react";

import { CATEGORIES, FIELD_TEMPLATES, categoryLabel, type CategoryId } from "@/lib/catalog";
import type { AccountDetail } from "@/lib/types";

type DraftField = { key: string; label: string; value: string; isSecret: boolean };

type Props = {
  account?: AccountDetail;
  defaultCategory?: string;
  onClose: () => void;
  onSaved: () => void;
};

export function AccountDialog({ account, defaultCategory = "ai", onClose, onSaved }: Props) {
  const editing = Boolean(account);
  const initialCategory: CategoryId = CATEGORIES.some((item) => item.id === defaultCategory)
    ? (defaultCategory as CategoryId)
    : "ai";

  const [title, setTitle] = useState(account?.title ?? "");
  const [category, setCategory] = useState<CategoryId>((account?.category as CategoryId) ?? initialCategory);
  const [username, setUsername] = useState(account?.username ?? "");
  const [url, setUrl] = useState(account?.url ?? "");
  const [notes, setNotes] = useState(account?.notes ?? "");
  const [tags, setTags] = useState((account?.tags ?? []).join(", "));
  const [fields, setFields] = useState<DraftField[]>(() => {
    if (account) {
      return account.fields.map((field) => ({
        key: field.key,
        label: field.label ?? "",
        value: "",
        isSecret: field.isSecret
      }));
    }
    return FIELD_TEMPLATES[initialCategory].map((template) => ({
      key: template.key,
      label: template.label,
      value: "",
      isSecret: template.isSecret
    }));
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const fieldCount = useMemo(() => fields.filter((field) => field.key.trim()).length, [fields]);

  const switchCategory = (next: CategoryId) => {
    setCategory(next);
    if (editing) return;
    setFields(
      FIELD_TEMPLATES[next].map((template) => ({
        key: template.key,
        label: template.label,
        value: "",
        isSecret: template.isSecret
      }))
    );
  };

  const fillMissing = () => {
    const existing = new Set(fields.map((field) => field.key));
    const additions = FIELD_TEMPLATES[category]
      .filter((template) => !existing.has(template.key))
      .map((template) => ({ key: template.key, label: template.label, value: "", isSecret: template.isSecret }));
    setFields([...fields, ...additions]);
  };

  const addField = () => {
    setFields([...fields, { key: "", label: "", value: "", isSecret: true }]);
  };

  const updateField = (index: number, patch: Partial<DraftField>) => {
    setFields((current) => current.map((field, position) => (position === index ? { ...field, ...patch } : field)));
  };

  const removeField = (index: number) => {
    setFields((current) => current.filter((_, position) => position !== index));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("标题必填");
      return;
    }

    const seen = new Set<string>();
    for (const field of fields) {
      if (!field.key.trim()) continue;
      if (!/^[a-zA-Z][a-zA-Z0-9_.-]*$/.test(field.key)) {
        setError(`字段名「${field.key}」不合法，只能以字母开头`);
        return;
      }
      if (seen.has(field.key)) {
        setError(`字段名「${field.key}」重复`);
        return;
      }
      seen.add(field.key);
    }

    const payloadFields = fields
      .filter((field) => field.key.trim())
      // 新建时留空 = 不建这个字段；编辑时留空 = 保持原值（后端按空串跳过重加密）
      .filter((field) => (editing ? true : field.value.length > 0))
      .map((field) => ({
        key: field.key.trim(),
        label: field.label.trim() || null,
        value: field.value,
        isSecret: field.isSecret
      }));

    const body = {
      title: title.trim(),
      category,
      username: username.trim() || null,
      url: url.trim() || null,
      notes: notes.trim() || null,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      fields: payloadFields
    };

    setPending(true);
    try {
      const response = await fetch(editing ? `/api/accounts/${account?.id}` : "/api/accounts", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "保存失败");
        return;
      }
      onSaved();
    } catch {
      setError("网络异常");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="modal">
      <div className="overlay" onClick={onClose} />
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head">
          <div className="modal-title">{editing ? "编辑账号" : "新建账号"}</div>
          <button type="button" className="icon-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="form-grid">
          <div className="full">
            <label className="lbl">标题</label>
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：OpenAI 主账号 / Gmail 工作邮箱"
              autoFocus
            />
          </div>

          <div>
            <label className="lbl">分类</label>
            <select className="select" value={category} onChange={(event) => switchCategory(event.target.value as CategoryId)}>
              {CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="lbl">标签（逗号分隔）</label>
            <input
              className="input"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="主力, 已付费"
            />
          </div>

          <div>
            <label className="lbl">用户名 / 邮箱</label>
            <input className="input" value={username} onChange={(event) => setUsername(event.target.value)} />
          </div>

          <div>
            <label className="lbl">网址</label>
            <input className="input" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" />
          </div>

          <div className="full">
            <label className="lbl">备注</label>
            <textarea className="textarea" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </div>

        <div className="section-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          字段（{fieldCount}）
          <button type="button" className="btn btn-sm btn-ghost" style={{ marginLeft: "auto" }} onClick={fillMissing}>
            按分类补全
          </button>
          <button type="button" className="btn btn-sm" onClick={addField}>
            + 自定义字段
          </button>
        </div>

        {fields.map((field, index) => (
          <div className="field-row" key={`${field.key}-${index}`} style={{ alignItems: "flex-start" }}>
            <div style={{ display: "grid", gap: 6, width: 132, flex: "none" }}>
              <input
                className="input mono"
                style={{ fontSize: 12, padding: "6px 8px" }}
                value={field.key}
                onChange={(event) => updateField(index, { key: event.target.value })}
                placeholder="fieldKey"
              />
              <input
                className="input"
                style={{ fontSize: 12, padding: "6px 8px" }}
                value={field.label}
                onChange={(event) => updateField(index, { label: event.target.value })}
                placeholder="显示名"
              />
            </div>

            <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
              <textarea
                className="textarea"
                style={{ minHeight: 40, fontSize: 12.5, padding: "7px 9px" }}
                value={field.value}
                onChange={(event) => updateField(index, { value: event.target.value })}
                placeholder={editing ? "留空保持原值" : "粘贴密钥或密码"}
                spellCheck={false}
              />
              <label className="lbl" style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}>
                <input
                  type="checkbox"
                  checked={field.isSecret}
                  onChange={(event) => updateField(index, { isSecret: event.target.checked })}
                />
                敏感字段（默认掩码）
              </label>
            </div>

            <button type="button" className="icon-btn" onClick={() => removeField(index)} title="移除">
              ✕
            </button>
          </div>
        ))}

        {error ? <div className="auth-error">{error}</div> : null}

        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "保存中…" : editing ? "保存修改" : `创建到「${categoryLabel(category)}」`}
          </button>
        </div>
      </form>
    </div>
  );
}