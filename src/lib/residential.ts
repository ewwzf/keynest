import type { ProxyProtocol, ProxyStatus, ResidentialProxyItem } from "./types";

// 静态住宅的常量与小工具（客户端也能引，不能带任何服务端依赖）

export const PROXY_PROTOCOLS: ProxyProtocol[] = ["socks5", "http", "https"];
export const PROXY_STATUSES: ProxyStatus[] = ["active", "standby", "disabled", "expired"];

export const proxyProtocolLabel: Record<string, string> = {
  socks5: "SOCKS5",
  http: "HTTP",
  https: "HTTPS"
};

export const proxyStatusLabel: Record<string, string> = {
  active: "可用",
  standby: "备用",
  disabled: "已停用",
  expired: "已过期"
};

// 密文 AAD 绑定到 proxy:<id>，与账号字段的 account:<id> 隔离
export const proxyAadId = (proxyId: string): string => `proxy:${proxyId}`;
export const PROXY_PASSWORD_FIELD = "password";

export const proxyEndpoint = (protocol: string, host: string, port: number): string =>
  `${protocol}://${host}:${port}`;

// 到期时间过了的，即使库里的 status 还是 active 也按「已过期」展示
export const effectiveProxyStatus = (item: Pick<ResidentialProxyItem, "status" | "expiresAt">): ProxyStatus => {
  if ((item.status === "active" || item.status === "standby") && item.expiresAt) {
    const expires = new Date(item.expiresAt).getTime();
    if (Number.isFinite(expires) && expires < Date.now()) return "expired";
  }
  return (item.status as ProxyStatus) ?? "active";
};

export const daysUntil = (iso: string | null): number | null => {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diff)) return null;
  return Math.ceil(diff / 86400000);
};

// 国家码/名称 → 徽标上的短字（最多 3 个字符：US / JP / HKG）
export const countryBadge = (country: string | null, city: string | null): string => {
  const raw = (country ?? city ?? "").trim();
  if (!raw) return "";
  const ascii = raw.replace(/[^A-Za-z]/g, "");
  if (ascii.length >= 2) return ascii.slice(0, 3).toUpperCase();
  return raw.slice(0, 2);
};

// 日期输入框给的是 YYYY-MM-DD，按本地时区当天 23:59:59 到期（而不是 UTC 零点）
export const parseExpiresAt = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const toDateInputValue = (iso: string | null): string => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};