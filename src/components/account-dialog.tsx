"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { ACCOUNT_STATUS, CATEGORIES, FIELD_TEMPLATES, categoryLabel, statusLabel, type AccountStatus, type CategoryId } from "@/lib/catalog";
import type { AccountDetail } from "@/lib/types";

import { BrandLogo } from "./brand-logo";
import { Icon } from "./icons";

type DraftField = { key: string; label: string; value: string; isSecret: boolean };

type Props = {
  account?: AccountDetail;
  defaultCategory?: string;
  onClose: () => void;
  onSaved: () => void;
};

// ---------- 密码生成器（纯浏览器端，用 Web Crypto 取随机数） ----------

type GenFlags = { upper: boolean; lower: boolean; digits: boolean; symbols: boolean };

// 去掉容易看混的字符：I O l o 0 1，以及会被 shell/URL 转义的引号、反斜杠、尖括号
const CHARSETS: Record<keyof GenFlags, string> = {
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  lower: "abcdefghijkmnpqrstuvwxyz",
  digits: "23456789",
  symbols: "!@#$%^&*-_=+?.,:;"
};

const GEN_FLAG_ORDER: (keyof GenFlags)[] = ["upper", "lower", "digits", "symbols"];
const GEN_FLAG_LABEL: Record<keyof GenFlags, string> = { upper: "A–Z", lower: "a–z", digits: "0–9", symbols: "!@#" };

const randomIndex = (max: number): number => {
  // 拒绝采样，避免取模偏差
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) return buffer[0] % max;
  }
};

const generatePassword = (length: number, flags: GenFlags): string => {
  const pools = GEN_FLAG_ORDER.filter((key) => flags[key]).map((key) => CHARSETS[key]);
  if (pools.length === 0) return "";
  const all = pools.join("");
  // 每个勾选的字符集至少先取一位，再补满长度，最后洗牌
  const chars: string[] = pools.map((pool) => pool[randomIndex(pool.length)]);
  while (chars.length < length) chars.push(all[randomIndex(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.slice(0, length).join("");
};

const passwordStrength = (length: number, flags: GenFlags) => {
  const poolSize = GEN_FLAG_ORDER.filter((key) => flags[key]).reduce((sum, key) => sum + CHARSETS[key].length, 0);
  const bits = poolSize > 0 ? length * Math.log2(poolSize) : 0;
  if (bits < 50) return { label: "弱", tone: "weak", pct: 25, bits };
  if (bits < 75) return { label: "一般", tone: "fair", pct: 50, bits };
  if (bits < 100) return { label: "强", tone: "good", pct: 76, bits };
  return { label: "很强", tone: "strong", pct: 100, bits };
};

export function AccountDialog({ account, defaultCategory = "ai", onClose, onSaved }: Props) {
  const editing = Boolean(account);
  const initialCategory: CategoryId = CATEGORIES.some((item) => item.id === defaultCategory)
    ? (defaultCategory as CategoryId)
    : "ai";

  const [title, setTitle] = useState(account?.title ?? "");
  const [category, setCategory] = useState<CategoryId>((account?.category as CategoryId) ?? initialCategory);
  const [status, setStatus] = useState<AccountStatus>((account?.status as AccountStatus) ?? "active");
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

  const [genIndex, setGenIndex] = useState<number | null>(null);
  const [genLen, setGenLen] = useState(20);
  const [genFlags, setGenFlags] = useState<GenFlags>({ upper: true, lower: true, digits: true, symbols: true });
  const [genValue, setGenValue] = useState("");
  const [genCopied, setGenCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    },
    []
  );

  const fieldCount = useMemo(() => fields.filter((field) => field.key.trim()).length, [fields]);
  const strength = useMemo(() => passwordStrength(genLen, genFlags), [genLen, genFlags]);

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
    setGenIndex((current) => {
      if (current === null) return current;
      if (current === index) return null;
      return current > index ? current - 1 : current;
    });
  };

  const toggleGenerator = (index: number) => {
    if (genIndex === index) {
      setGenIndex(null);
      return;
    }
    setGenIndex(index);
    setGenValue(generatePassword(genLen, genFlags));
    setGenCopied(false);
  };

  const changeLength = (length: number) => {
    setGenLen(length);
    setGenValue(generatePassword(length, genFlags));
    setGenCopied(false);
  };

  const toggleFlag = (key: keyof GenFlags) => {
    const next = { ...genFlags, [key]: !genFlags[key] };
    if (!GEN_FLAG_ORDER.some((item) => next[item])) return; // 至少保留一组字符
    setGenFlags(next);
    setGenValue(generatePassword(genLen, next));
    setGenCopied(false);
  };

  const copyGenerated = async () => {
    if (!genValue) return;
    try {
      await navigator.clipboard.writeText(genValue);
      setGenCopied(true);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setGenCopied(false), 1600);
    } catch {
      // 剪贴板不可用时用户还可以直接选中结果复制
    }
  };

  const useGenerated = () => {
    if (genIndex === null || !genValue) return;
    updateField(genIndex, { value: genValue });
    setGenIndex(null);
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
      status,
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
          <div className="modal-head-main">
            <BrandLogo title={title || "·"} url={url} username={username} category={category} />
            <div className="modal-title">{editing ? "编辑账号" : "新建账号"}</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={15} />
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

          <div className="full">
            <label className="lbl">分类</label>
            <div className="cat-pills" role="radiogroup" aria-label="分类">
              {CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={category === item.id}
                  className="cat-pill"
                  data-active={category === item.id}
                  onClick={() => switchCategory(item.id)}
                >
                  <span className="chip-dot" style={{ color: item.accent }} />
                  {item.label}
                </button>
              ))}
            </div>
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
            <label className="lbl">状态</label>
            <div className="pill-group" role="radiogroup" aria-label="状态">
              {ACCOUNT_STATUS.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={status === item}
                  className="pill-btn status-choice"
                  data-active={status === item}
                  onClick={() => setStatus(item)}
                >
                  {statusLabel[item]}
                </button>
              ))}
            </div>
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
          <div key={`${field.key}-${index}`}>
            <div className="field-row" style={{ alignItems: "flex-start" }}>
              <div style={{ display: "grid", gap: 6, width: 132, flex: "none" }}>
                <input
                  className="input mono"
                  style={{ fontSize: 12, padding: "6px 8px" }}
                  value={field.key}
                  onChange={(event) => updateField(index, { key: event.target.value })}
                  placeholder="fieldKey"
                  aria-label="字段名"
                />
                <input
                  className="input"
                  style={{ fontSize: 12, padding: "6px 8px" }}
                  value={field.label}
                  onChange={(event) => updateField(index, { label: event.target.value })}
                  placeholder="显示名"
                  aria-label="显示名"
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
                  autoComplete="off"
                  aria-label="字段值"
                />
                <div className="field-flags-row">
                  <label className="lbl" style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={field.isSecret}
                      onChange={(event) => updateField(index, { isSecret: event.target.checked })}
                    />
                    敏感字段（默认掩码）
                  </label>
                  {field.isSecret ? (
                    <button
                      type="button"
                      className="link-btn gen-link"
                      data-open={genIndex === index}
                      onClick={() => toggleGenerator(index)}
                    >
                      <Icon name="shuffle" size={12} />
                      {genIndex === index ? "收起生成器" : "生成密码"}
                    </button>
                  ) : null}
                </div>
              </div>

              <button type="button" className="icon-btn" onClick={() => removeField(index)} title="移除" aria-label="移除字段">
                <Icon name="x" size={14} />
              </button>
            </div>

            {genIndex === index ? (
              <div className="gen-panel">
                <div className="gen-head">
                  <span className="gen-title">
                    <Icon name="shuffle" size={13} />
                    生成强密码
                    <span className="dim"> · 仅在本机浏览器生成</span>
                  </span>
                  <button type="button" className="icon-btn" onClick={() => setGenIndex(null)} title="关闭生成器" aria-label="关闭生成器">
                    <Icon name="x" size={13} />
                  </button>
                </div>

                <div className="gen-result">
                  <span className="gen-value mono">{genValue || "—"}</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => void copyGenerated()}>
                    <Icon name={genCopied ? "check" : "copy"} size={12} />
                    {genCopied ? "已复制" : "复制"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setGenValue(generatePassword(genLen, genFlags));
                      setGenCopied(false);
                    }}
                    title="换一个"
                    aria-label="重新生成"
                  >
                    <Icon name="shuffle" size={12} />
                  </button>
                </div>

                <div className="gen-strength" data-tone={strength.tone}>
                  <div className="gen-bar" aria-hidden="true">
                    <span style={{ width: `${strength.pct}%` }} />
                  </div>
                  <span className="gen-strength-label">
                    强度 {strength.label} · 约 {Math.round(strength.bits)} bit 熵
                  </span>
                </div>

                <div className="gen-row">
                  <label className="gen-len">
                    <span className="lbl" style={{ margin: 0 }}>
                      长度
                    </span>
                    <input
                      type="range"
                      min={12}
                      max={64}
                      value={genLen}
                      onChange={(event) => changeLength(Number(event.target.value))}
                      aria-label="密码长度"
                    />
                    <span className="gen-len-num mono">{genLen}</span>
                  </label>
                </div>

                <div className="gen-flags">
                  {GEN_FLAG_ORDER.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className="pill-btn gen-flag"
                      data-active={genFlags[key]}
                      aria-pressed={genFlags[key]}
                      onClick={() => toggleFlag(key)}
                    >
                      {GEN_FLAG_LABEL[key]}
                    </button>
                  ))}
                </div>

                <div className="gen-actions">
                  <button type="button" className="btn btn-sm btn-primary" onClick={useGenerated} disabled={!genValue}>
                    使用此密码
                  </button>
                  <span className="dim">随机数来自 crypto.getRandomValues，不会上传到服务器。</span>
                </div>
              </div>
            ) : null}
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