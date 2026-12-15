export const CATEGORIES = [
  { id: "ai", label: "AI 账号", accent: "#7C9CFF" },
  { id: "email", label: "邮箱", accent: "#5FD0B6" },
  { id: "cloud", label: "云服务", accent: "#8AB4F8" },
  { id: "dev", label: "开发者", accent: "#C29BFF" },
  { id: "social", label: "社交", accent: "#FF9BC4" },
  { id: "payment", label: "支付", accent: "#FFC978" },
  { id: "server", label: "服务器", accent: "#9EE06C" },
  { id: "other", label: "其他", accent: "#9AA7BD" }
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const categoryLabel = (id: string): string =>
  CATEGORIES.find((category) => category.id === id)?.label ?? "其他";

export const categoryAccent = (id: string): string =>
  CATEGORIES.find((category) => category.id === id)?.accent ?? "#9AA7BD";

export const ACCOUNT_STATUS = ["active", "expiring", "expired", "disabled"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUS)[number];

export const statusLabel: Record<AccountStatus, string> = {
  active: "正常",
  expiring: "即将到期",
  expired: "已过期",
  disabled: "已停用"
};

// 字段模板：新建账号时按分类预填，之后仍可自由增删字段。
// 每个字段的 isSecret 决定它在详情页是默认掩码还是直接展示。
export type FieldTemplate = { key: string; label: string; isSecret: boolean };

export const FIELD_TEMPLATES: Record<CategoryId, FieldTemplate[]> = {
  ai: [
    { key: "apiKey", label: "API Key", isSecret: true },
    { key: "orgId", label: "Organization ID", isSecret: false },
    { key: "baseUrl", label: "Base URL", isSecret: false },
    { key: "monthlyBudget", label: "月度额度", isSecret: false },
    { key: "backupCodes", label: "2FA 备份码", isSecret: true }
  ],
  email: [
    { key: "password", label: "密码", isSecret: true },
    { key: "recoveryEmail", label: "备用邮箱", isSecret: false },
    { key: "appPassword", label: "应用专用密码", isSecret: true },
    { key: "totpSecret", label: "TOTP 密钥", isSecret: true },
    { key: "imapServer", label: "IMAP 服务器", isSecret: false }
  ],
  cloud: [
    { key: "accessKeyId", label: "Access Key ID", isSecret: false },
    { key: "secretAccessKey", label: "Secret Access Key", isSecret: true },
    { key: "region", label: "Region", isSecret: false },
    { key: "consolePassword", label: "控制台密码", isSecret: true }
  ],
  dev: [
    { key: "token", label: "Personal Access Token", isSecret: true },
    { key: "sshKey", label: "SSH 私钥", isSecret: true },
    { key: "webhookSecret", label: "Webhook Secret", isSecret: true }
  ],
  social: [
    { key: "password", label: "密码", isSecret: true },
    { key: "totpSecret", label: "TOTP 密钥", isSecret: true },
    { key: "backupCodes", label: "2FA 备份码", isSecret: true }
  ],
  payment: [
    { key: "password", label: "密码", isSecret: true },
    { key: "apiKey", label: "API Key", isSecret: true },
    { key: "merchantId", label: "商户号", isSecret: false },
    { key: "totpSecret", label: "TOTP 密钥", isSecret: true }
  ],
  server: [
    { key: "rootPassword", label: "root 密码", isSecret: true },
    { key: "sshKey", label: "SSH 私钥", isSecret: true },
    { key: "panelUrl", label: "面板地址", isSecret: false },
    { key: "panelPassword", label: "面板密码", isSecret: true }
  ],
  other: [
    { key: "password", label: "密码", isSecret: true },
    { key: "note", label: "备注", isSecret: false }
  ]
};