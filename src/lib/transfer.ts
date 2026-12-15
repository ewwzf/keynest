// 导入 / 导出用的纯函数：CSV 解析与生成、外部密码管理器格式识别、自动分类。
// 客户端（弹窗预览）和服务端（导入接口）共用，不能引任何 node 专属模块。

import { CATEGORIES, categoryLabel, type CategoryId } from "./catalog";
import { resolveBrandSlug } from "./logos";

export const BACKUP_FORMAT = "keynest-backup";
export const BACKUP_VERSION = 1;

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  kdf: { algorithm: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: { algorithm: "aes-256-gcm"; iv: string; tag: string };
  data: string;
};

export type ImportField = { key: string; label: string | null; value: string; isSecret: boolean };

export type ImportDraft = {
  title: string;
  category: CategoryId | null;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  fields: ImportField[];
};

export type ExportAccount = {
  title: string;
  category: string;
  status: string;
  favorite: boolean;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  fields: { key: string; label: string | null; value: string; isSecret: boolean }[];
};

export type CsvFormat = "keynest" | "chrome" | "bitwarden" | "lastpass" | "generic" | "1pux";

export const CSV_FORMAT_LABEL: Record<CsvFormat, string> = {
  keynest: "Keynest CSV",
  chrome: "Chrome / Edge 密码 CSV",
  bitwarden: "Bitwarden CSV",
  lastpass: "LastPass CSV",
  generic: "通用 CSV",
  "1pux": "1Password 1PUX"
};

// ---------- CSV 解析 / 序列化（RFC 4180） ----------

export const parseCsv = (text: string): string[][] => {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }

  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // 丢掉完全空白的行
  return rows.filter((line) => line.some((value) => value.trim() !== ""));
};

const csvCell = (value: string): string => {
  if (/[",\r\n]/.test(value) || /^\s|\s$/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
};

export const toCsv = (rows: string[][]): string => rows.map((row) => row.map(csvCell).join(",")).join("\r\n");

// ---------- 表头识别 ----------

const normalizeHeader = (header: string): string =>
  header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

const indexOf = (headers: string[], candidates: string[]): number => {
  for (const candidate of candidates) {
    const found = headers.indexOf(candidate);
    if (found >= 0) return found;
  }
  return -1;
};

const cellAt = (row: string[], index: number): string => (index >= 0 ? (row[index] ?? "").trim() : "");

// 密钥值原样取用（不 trim），空格也可能是密码的一部分
const rawAt = (row: string[], index: number): string => (index >= 0 ? (row[index] ?? "") : "");

const splitTags = (raw: string): string[] => {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const piece of raw.split(/[,，;；|]/)) {
    const tag = piece.trim().slice(0, 32);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
};

const cleanFieldKey = (raw: string): string => raw.trim().replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 64);

const validCategory = (raw: string | null): CategoryId | null => {
  if (!raw) return null;
  const id = raw.trim().toLowerCase();
  if (CATEGORIES.some((item) => item.id === id)) return id as CategoryId;
  // 常见别名
  if (/mail|邮箱|邮件/.test(id)) return "email";
  if (/ai|llm|人工智能/.test(id)) return "ai";
  if (/cloud|云/.test(id)) return "cloud";
  if (/dev|开发|代码/.test(id)) return "dev";
  if (/social|社交/.test(id)) return "social";
  if (/pay|支付|金融/.test(id)) return "payment";
  if (/server|服务器|vps|主机/.test(id)) return "server";
  return "other";
};

export const detectCsvFormat = (rows: string[][]): CsvFormat => {
  const headers = (rows[0] ?? []).map(normalizeHeader);
  if (headers.some((header) => header.startsWith("field:")) || headers.includes("secret_fields")) return "keynest";
  if (headers.includes("login_uri") || headers.includes("login_password")) return "bitwarden";
  if (headers.includes("grouping") && headers.includes("extra") && headers.includes("password")) return "lastpass";
  if (headers.includes("name") && headers.includes("password") && (headers.includes("url") || headers.includes("website"))) {
    return "chrome";
  }
  return "generic";
};

const fallbackTitle = (title: string, url: string, username: string, index: number): string => {
  if (title.trim()) return title.trim().slice(0, 120);
  if (url.trim()) {
    try {
      return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "");
    } catch {
      return url.trim().slice(0, 120);
    }
  }
  if (username.trim()) return username.trim().slice(0, 120);
  return `导入的账号 ${index + 1}`;
};

/** 把任意格式的 CSV 解析成统一的草稿列表。category 为空表示「交给自动分类」 */
export const parseImportCsv = (text: string): { format: CsvFormat; drafts: ImportDraft[] } => {
  const rows = parseCsv(text);
  if (rows.length < 2) return { format: detectCsvFormat(rows), drafts: [] };

  const rawHeaders = rows[0];
  const headers = rawHeaders.map(normalizeHeader);
  const format = detectCsvFormat(rows);
  const data = rows.slice(1);

  // 列定位：不同来源的列名略有差异，统一按候选名找
  const col = {
    title: indexOf(headers, ["title", "name", "account", "login_title"]),
    category: indexOf(headers, ["category", "category_id"]),
    status: indexOf(headers, ["status"]),
    favorite: indexOf(headers, ["favorite", "fav", "starred"]),
    username: indexOf(headers, ["username", "login_username", "user", "login", "email", "account_username"]),
    password: indexOf(headers, ["password", "login_password", "pass"]),
    url: indexOf(headers, ["url", "website", "login_uri", "web_site", "uri", "link", "site"]),
    notes: indexOf(headers, ["notes", "note", "extra", "comments", "comment"]),
    tags: indexOf(headers, ["tags", "tag", "folder", "grouping", "groups", "group"]),
    type: indexOf(headers, ["type", "item_type"]),
    totp: indexOf(headers, ["login_totp", "totp", "2fa", "totp_secret"]),
    secretFields: indexOf(headers, ["secret_fields"])
  };

  // Keynest CSV 的动态字段列：表头形如 field:apiKey，key 要保留原始大小写
  const fieldColumns: { index: number; key: string }[] = [];
  rawHeaders.forEach((raw, index) => {
    const trimmed = raw.replace(/^\uFEFF/, "").trim();
    if (trimmed.toLowerCase().startsWith("field:")) {
      const key = cleanFieldKey(trimmed.slice("field:".length));
      if (key && /^[a-zA-Z]/.test(key)) fieldColumns.push({ index, key });
    }
  });

  const drafts: ImportDraft[] = [];
  data.forEach((row, rowIndex) => {
    // Bitwarden 里 note / card / identity 不是登录项，跳过
    if (format === "bitwarden") {
      const type = cellAt(row, col.type).toLowerCase();
      if (type && type !== "login") return;
    }

    const title = fallbackTitle(cellAt(row, col.title), cellAt(row, col.url), cellAt(row, col.username), rowIndex);
    const username = cellAt(row, col.username) || null;
    const url = cellAt(row, col.url) || null;
    const notes = cellAt(row, col.notes) || null;
    const tags = splitTags(cellAt(row, col.tags));
    const fields: ImportField[] = [];
    const seenKeys = new Set<string>();

    if (format === "keynest") {
      const secretList = new Set(
        cellAt(row, col.secretFields)
          .split(/[;,，]/)
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean)
      );
      for (const column of fieldColumns) {
        const value = rawAt(row, column.index);
        if (!value.trim() || seenKeys.has(column.key)) continue;
        seenKeys.add(column.key);
        fields.push({ key: column.key, label: null, value, isSecret: secretList.has(column.key.toLowerCase()) });
      }
    } else {
      const password = rawAt(row, col.password);
      if (password.trim()) {
        seenKeys.add("password");
        fields.push({ key: "password", label: "密码", value: password, isSecret: true });
      }
      const totp = rawAt(row, col.totp);
      if (totp.trim()) {
        seenKeys.add("totpSecret");
        fields.push({ key: "totpSecret", label: "TOTP 密钥", value: totp, isSecret: true });
      }
    }

    // 一行里既没有密码也没有其他字段、标题账号全空的行没有导入价值
    if (fields.length === 0 && !username && !url && !notes && !cellAt(row, col.title)) return;

    drafts.push({
      title,
      category: validCategory(cellAt(row, col.category) || null),
      username,
      url,
      notes,
      tags,
      fields
    });
  });

  return { format, drafts };
};

// ---------- 自动分类 ----------

const BRAND_CATEGORY: Record<string, CategoryId> = {
  openai: "ai",
  anthropic: "ai",
  googlegemini: "ai",
  perplexity: "ai",
  huggingface: "ai",
  ollama: "ai",
  deepseek: "ai",
  mistralai: "ai",
  cursor: "ai",
  githubcopilot: "ai",
  openrouter: "ai",
  gmail: "email",
  microsoftoutlook: "email",
  protonmail: "email",
  zoho: "email",
  icloud: "email",
  yandexcloud: "cloud",
  alibabacloud: "cloud",
  amazonwebservices: "cloud",
  microsoftazure: "cloud",
  googlecloud: "cloud",
  cloudflare: "cloud",
  digitalocean: "cloud",
  hetzner: "cloud",
  vultr: "cloud",
  vercel: "dev",
  netlify: "dev",
  supabase: "dev",
  railway: "dev",
  heroku: "dev",
  github: "dev",
  gitlab: "dev",
  bitbucket: "dev",
  npm: "dev",
  docker: "dev",
  postgresql: "dev",
  redis: "dev",
  mongodb: "dev",
  mysql: "dev",
  nginx: "dev",
  stackoverflow: "dev",
  jetbrains: "dev",
  bitwarden: "dev",
  "1password": "dev",
  figma: "dev",
  notion: "dev",
  x: "social",
  discord: "social",
  telegram: "social",
  slack: "social",
  wechat: "social",
  sinaweibo: "social",
  reddit: "social",
  youtube: "social",
  instagram: "social",
  facebook: "social",
  tiktok: "social",
  linkedin: "social",
  whatsapp: "social",
  stripe: "payment",
  paypal: "payment",
  visa: "payment",
  mastercard: "payment",
  alipay: "payment",
  coinbase: "payment",
  binance: "payment",
  ubuntu: "server",
  debian: "server",
  centos: "server",
  linux: "server"
};

const KEYWORD_CATEGORY: [RegExp, CategoryId][] = [
  [/邮箱|邮件|e-?mail|gmail|outlook|hotmail|proton|imap|smtp|foxmail|yeah\.net|163\.com/i, "email"],
  [/openai|chatgpt|claude|anthropic|gemini|deepseek|perplexity|midjourney|mistral|hugging\s*face|\bai\b|大模型|模型/i, "ai"],
  [/阿里云|腾讯云|华为云|aws|amazon\s*web|azure|google\s*cloud|\bgcp\b|cloudflare|digitalocean|vultr|hetzner|云服务|对象存储|\bs3\b/i, "cloud"],
  [/github|gitlab|bitbucket|npm|docker|vercel|netlify|supabase|pypi|开发者|代码仓库|域名|dns/i, "dev"],
  [/stripe|paypal|支付宝|alipay|微信支付|visa|mastercard|银行|币安|binance|okx|coinbase|收款|支付/i, "payment"],
  [/twitter|twitter\.com|微博|weibo|discord|telegram|电报|微信|wechat|抖音|tiktok|instagram|facebook|linkedin|领英|reddit|youtube|小红书|bilibili|哔哩/i, "social"],
  [/\bx\.com\b|^x\b|\bx\s*\/|vps|ecs|ssh|服务器|主机|宝塔|1panel|centos|ubuntu|debian|nginx|端口/i, "server"]
];

/** 根据标题与网址猜分类；认不出归到「其他」 */
export const guessCategory = (title: string, url?: string | null): CategoryId => {
  const slug = resolveBrandSlug({ title, url });
  if (slug && BRAND_CATEGORY[slug]) return BRAND_CATEGORY[slug];
  const text = `${title} ${url ?? ""}`;
  for (const [pattern, category] of KEYWORD_CATEGORY) {
    if (pattern.test(text)) return category;
  }
  return "other";
};

// ---------- 导出：Keynest CSV（字段分列，可再导入） ----------

export const buildKeynestCsv = (accounts: ExportAccount[]): string => {
  // 字段列按出现频率从高到低排列，常见的 apiKey / password 排在前面
  const frequency = new Map<string, number>();
  for (const account of accounts) {
    for (const field of account.fields) {
      frequency.set(field.key, (frequency.get(field.key) ?? 0) + 1);
    }
  }
  const keys = [...frequency.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key]) => key);

  const header = [
    "title",
    "category",
    "status",
    "favorite",
    "username",
    "url",
    "tags",
    "notes",
    "secret_fields",
    ...keys.map((key) => `field:${key}`)
  ];

  const rows: string[][] = [header];
  for (const account of accounts) {
    const byKey = new Map(account.fields.map((field) => [field.key, field]));
    const secretKeys = account.fields.filter((field) => field.isSecret).map((field) => field.key);
    rows.push([
      account.title,
      account.category,
      account.status,
      account.favorite ? "true" : "false",
      account.username ?? "",
      account.url ?? "",
      account.tags.join(", "),
      account.notes ?? "",
      secretKeys.join(";"),
      ...keys.map((key) => byKey.get(key)?.value ?? "")
    ]);
  }
  return toCsv(rows);
};

// ---------- 导出：Chrome / Edge 兼容 CSV ----------

const pickPasswordField = (fields: ExportAccount["fields"]) => {
  const exact = fields.find((field) => field.key === "password" && field.value);
  if (exact) return exact;
  const named = fields.find((field) => /pass(word)?/i.test(field.key) && field.value);
  if (named) return named;
  return fields.find((field) => field.isSecret && field.value);
};

export const buildChromeCsv = (accounts: ExportAccount[]): string => {
  const rows: string[][] = [["name", "url", "username", "password", "note"]];
  for (const account of accounts) {
    const passwordField = pickPasswordField(account.fields);
    const parts: string[] = [];
    parts.push(`[${categoryLabel(account.category)}]`);
    if (account.tags.length > 0) parts.push(account.tags.map((tag) => `#${tag}`).join(" "));
    if (account.notes) parts.push(account.notes);
    const extras = account.fields.filter((field) => field !== passwordField && field.value);
    if (extras.length > 0) {
      parts.push(extras.map((field) => `${field.label ?? field.key}: ${field.value}`).join(" ; "));
    }
    rows.push([account.title, account.url ?? "", account.username ?? "", passwordField?.value ?? "", parts.join(" | ")]);
  }
  return toCsv(rows);
};