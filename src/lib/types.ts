export type FieldMeta = { key: string; label: string | null; isSecret: boolean };

export type AccountListItem = {
  id: string;
  title: string;
  category: string;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  status: string;
  favorite: boolean;
  updatedAt: string;
  fields: FieldMeta[];
};

// 侧边栏与概览条用的全局计数：不受当前搜索/筛选影响
export type AccountCounts = {
  all: number;
  favorite: number;
  byCategory: Record<string, number>;
  tags: { tag: string; count: number }[];
  fields: { total: number; secret: number };
};

export type AccountDetail = {
  id: string;
  title: string;
  category: string;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  status: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  fields: FieldMeta[];
};

export type AuditRow = {
  id: string;
  action: string;
  fieldKey: string | null;
  createdAt: string;
  ip: string | null;
  actorEmail: string | null;
  accountId: string | null;
  accountTitle: string | null;
  metadata?: unknown;
  userAgent?: string | null;
};

export type AuditStats = { total: number; day: number; reveals: number };

// ---------- 静态住宅 ----------
export type ProxyProtocol = "socks5" | "http" | "https";
export type ProxyStatus = "active" | "standby" | "disabled" | "expired";

export type ResidentialProxyItem = {
  id: string;
  label: string;
  provider: string | null;
  country: string | null;
  city: string | null;
  host: string;
  port: number;
  protocol: string;
  username: string | null;
  hasPassword: boolean;
  status: string;
  expiresAt: string | null;
  note: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

// ---------- 配置 / 侧栏 ----------
export type SortKey = "recent" | "name" | "fields";

export type AppConfig = {
  workspaceName: string;
  defaultCategory: string;
  defaultSort: SortKey;
  sessionHours: number;
  defaultProxyProtocol: ProxyProtocol;
  residentialService: boolean;
};

export type SidebarCounts = {
  all: number;
  favorite: number;
  residential: number;
  byCategory: Record<string, number>;
  tags: { tag: string; count: number }[];
};

export type ServiceState = {
  residential: boolean;
  totpEnabled: boolean;
  recoveryRemaining: number | null;
  proxies: { total: number; active: number; disabled: number };
};

export type SecurityEventRow = {
  id: string;
  action: string;
  createdAt: string;
  ip: string | null;
  metadata?: unknown;
};

export type SecurityOverview = {
  user: {
    email: string;
    createdAt: string;
    lastLoginAt: string | null;
    totpEnabled: boolean;
    recoveryRemaining: number | null;
    recoveryUsedCount: number;
    recoveryLastUsedAt: string | null;
  };
  crypto: { algorithm: string; kdf: string; version: string; keySource: string };
  session: { hours: number };
  counts: {
    accounts: number;
    fields: { total: number; secret: number };
    versions: number;
    audit: number;
    proxies: number;
  };
  risks: { last24h: number; last7d: number };
  logins7d: number;
  recoveryUsed: number;
  recentEvents: SecurityEventRow[];
  recentLogins: SecurityEventRow[];
};

export type ServersOverview = {
  runtime: {
    node: string;
    platform: string;
    arch: string;
    pid: number;
    uptimeSec: number;
    cpuCores: number;
    memory: { rss: number; heapUsed: number; heapTotal: number; total: number; free: number };
    nodeEnv: string;
  };
  database: {
    version: string;
    name: string;
    sizeBytes: number;
    pool: { total: number; idle: number; waiting: number };
    tables: { name: string; rows: number }[];
  };
  serverAccounts: {
    id: string;
    title: string;
    username: string | null;
    url: string | null;
    status: string;
    fieldCount: number;
    updatedAt: string;
  }[];
};

// 版本快照：存的是「当时这一份账号的完整明文状态」，整份加密后落库。
// fields.value 允许空串（历史遗留数据），恢复时会被跳过。
export type SnapshotField = { key: string; label: string | null; value: string; isSecret: boolean };

export type AccountSnapshot = {
  title?: string;
  category?: string;
  username?: string | null;
  url?: string | null;
  notes?: string | null;
  tags?: string[];
  status?: string;
  fields?: SnapshotField[];
};

export type VersionSummary = {
  id: string;
  version: number;
  createdAt: string;
  actorEmail: string | null;
};