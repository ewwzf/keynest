// 1Password 1PUX 导入：.1pux 是 ZIP，内含 export.attributes 与 export.data（JSON）。
// 格式参考 1Password 官方文档 https://support.1password.com/1pux-format/
// 这里只做纯函数解析，输出和 CSV 导入相同的 ImportDraft，复用弹窗预览与 /api/accounts/import。

import type { ImportDraft, ImportField } from "./transfer";
import { unzip } from "./zip";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

const clamp = (value: string, max: number): string => (value.length > max ? value.slice(0, max) : value);

const slugKey = (raw: string, used: Set<string>, fallback: string): string => {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  const head = /^[a-z]/.test(base) ? base : `f_${base || fallback}`;
  let key = head;
  let n = 2;
  while (used.has(key)) {
    key = `${head}_${n}`;
    n += 1;
  }
  used.add(key);
  return clamp(key, 64);
};

// TOTP 字段可能是 otpauth://totp/...?secret=XXX 完整 URI，也可能是纯 base32
const extractTotpSecret = (raw: string): string | null => {
  const value = raw.trim();
  if (!value) return null;
  if (/^otpauth:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      const secret = url.searchParams.get("secret");
      return secret ? secret.replace(/\s+/g, "").toUpperCase() : null;
    } catch {
      return null;
    }
  }
  const compact = value.replace(/\s+/g, "");
  return /^[A-Z2-7=]{16,}$/i.test(compact) ? compact.toUpperCase() : null;
};

type Extracted = { text: string; secret: boolean; totp?: boolean } | { attachment: true };

const TEXT_KEYS = [
  "string",
  "concealed",
  "email",
  "url",
  "phone",
  "date",
  "monthYear",
  "menu",
  "reference",
  "creditCardNumber",
  "creditCardType",
  "address"
] as const;

// section 里的字段值是 tagged union：{ string: "..." } / { concealed: "..." } / { totp: "otpauth://..." } ...
const extractValue = (raw: unknown): Extracted | null => {
  if (typeof raw === "string") return raw.trim() ? { text: raw, secret: false } : null;
  if (!isObject(raw)) return null;

  if ("file" in raw) return { attachment: true };

  if ("totp" in raw) {
    const secret = extractTotpSecret(str(raw.totp));
    return secret ? { text: secret, secret: true, totp: true } : null;
  }

  if ("sshKey" in raw && isObject(raw.sshKey)) {
    const privateKey = str(raw.sshKey.privateKey);
    return privateKey.trim() ? { text: privateKey, secret: true } : null;
  }

  for (const key of TEXT_KEYS) {
    if (!(key in raw)) continue;
    const value = raw[key];
    let text = "";
    if (typeof value === "string" || typeof value === "number") text = String(value);
    else if (isObject(value)) {
      // address 之类的嵌套对象：把非空字符串值拼起来
      text = Object.values(value)
        .map((item) => str(item).trim())
        .filter(Boolean)
        .join(" ");
    }
    if (!text.trim()) return null;
    return { text, secret: key === "concealed" };
  }

  return null;
};

export type P1uxSkipped = { archived: number; attachments: number; empty: number };

export type P1uxResult = {
  version: number | null;
  drafts: ImportDraft[];
  skipped: P1uxSkipped;
};

export const parse1pux = async (bytes: Uint8Array): Promise<P1uxResult> => {
  const entries = await unzip(bytes, {
    filter: (name) => {
      const lower = name.toLowerCase();
      return lower === "export.data" || lower.endsWith("/export.data") || lower === "export.attributes" || lower.endsWith("/export.attributes");
    }
  });

  const findEntry = (suffix: string): Uint8Array | undefined => {
    for (const [name, content] of entries) {
      if (name.toLowerCase().endsWith(suffix)) return content;
    }
    return undefined;
  };

  const dataBytes = findEntry("export.data");
  if (!dataBytes) throw new Error("1PUX 压缩包里找不到 export.data");
  const decoder = new TextDecoder("utf-8");

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(dataBytes));
  } catch {
    throw new Error("1PUX 的 export.data 不是有效的 JSON");
  }
  if (!isObject(parsed)) throw new Error("1PUX 的 export.data 结构不正确");

  let version: number | null = null;
  const attributesBytes = findEntry("export.attributes");
  if (attributesBytes) {
    try {
      const attributes = JSON.parse(decoder.decode(attributesBytes)) as unknown;
      if (isObject(attributes) && typeof attributes.version === "number") version = attributes.version;
    } catch {
      // attributes 只是元信息，解析失败不影响导入
    }
  }

  const drafts: ImportDraft[] = [];
  const skipped: P1uxSkipped = { archived: 0, attachments: 0, empty: 0 };
  let ordinal = 0;

  const rawAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
  for (const rawAccount of rawAccounts) {
    if (!isObject(rawAccount)) continue;
    const vaults = Array.isArray(rawAccount.vaults) ? rawAccount.vaults : [];
    for (const rawVault of vaults) {
      if (!isObject(rawVault)) continue;
      const items = Array.isArray(rawVault.items) ? rawVault.items : [];
      for (const rawItem of items) {
        ordinal += 1;
        if (!isObject(rawItem)) continue;

        // 归档 / 回收站条目默认跳过，避免把旧密码又导回来
        const state = str(rawItem.state).toLowerCase();
        if (state && state !== "active") {
          skipped.archived += 1;
          continue;
        }

        const overview = isObject(rawItem.overview) ? rawItem.overview : {};
        const details = isObject(rawItem.details) ? rawItem.details : {};

        const titleRaw = str(overview.title).trim();
        let url = str(overview.url).trim();
        if (!url && Array.isArray(overview.urls)) {
          for (const entry of overview.urls) {
            if (isObject(entry) && str(entry.url).trim()) {
              url = str(entry.url).trim();
              break;
            }
          }
        }

        const tags: string[] = [];
        const seenTags = new Set<string>();
        if (Array.isArray(overview.tags)) {
          for (const rawTag of overview.tags) {
            const tag = clamp(str(rawTag).trim(), 32);
            if (!tag || seenTags.has(tag)) continue;
            seenTags.add(tag);
            tags.push(tag);
            if (tags.length >= 20) break;
          }
        }

        // 用户名 / 密码：loginFields 里按 designation 找，找不到再退回 details.username / details.password
        let username = "";
        let password = "";
        if (Array.isArray(details.loginFields)) {
          for (const entry of details.loginFields) {
            if (!isObject(entry)) continue;
            const designation = str(entry.designation).toLowerCase();
            const name = str(entry.name).toLowerCase();
            const value = str(entry.value);
            if (!username && (designation === "username" || name === "username")) username = value.trim();
            if (!password && (designation === "password" || name === "password")) password = value;
          }
        }
        if (!username) username = str(details.username).trim();
        if (!password) password = str(details.password);

        const notes = str(details.notesPlain).trim();

        const fields: ImportField[] = [];
        const usedKeys = new Set<string>();

        if (password.trim()) {
          usedKeys.add("password");
          fields.push({ key: "password", label: "密码", value: clamp(password, 20000), isSecret: true });
        }

        if (Array.isArray(details.sections)) {
          let fieldOrdinal = 0;
          for (const rawSection of details.sections) {
            if (!isObject(rawSection)) continue;
            const sectionFields = Array.isArray(rawSection.fields) ? rawSection.fields : [];
            for (const rawField of sectionFields) {
              if (!isObject(rawField)) continue;
              fieldOrdinal += 1;
              const extracted = extractValue(rawField.value);
              if (!extracted) continue;
              if ("attachment" in extracted) {
                skipped.attachments += 1;
                continue;
              }
              const label = str(rawField.title).trim() || str(rawField.id).trim() || "字段";
              if (extracted.totp) {
                if (!usedKeys.has("totpSecret")) {
                  usedKeys.add("totpSecret");
                  fields.push({ key: "totpSecret", label: "TOTP 密钥", value: clamp(extracted.text, 200), isSecret: true });
                }
                continue;
              }
              const key = slugKey(str(rawField.id) || str(rawField.title), usedKeys, `field_${fieldOrdinal}`);
              if (fields.length >= 50) break;
              fields.push({
                key,
                label: clamp(label, 80),
                value: clamp(extracted.text, 20000),
                isSecret: extracted.secret
              });
            }
          }
        }

        let title = titleRaw;
        if (!title && url) {
          try {
            title = new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "");
          } catch {
            // 忽略非法 URL
          }
        }
        if (!title) title = username || `1Password 条目 ${ordinal}`;

        if (!titleRaw && !username && !url && !notes && fields.length === 0) {
          skipped.empty += 1;
          continue;
        }

        drafts.push({
          title: clamp(title, 120),
          category: null,
          username: username ? clamp(username, 200) : null,
          url: url ? clamp(url, 500) : null,
          notes: notes ? clamp(notes, 8000) : null,
          tags,
          fields
        });
      }
    }
  }

  return { version, drafts, skipped };
};