import { and, eq, isNull } from "drizzle-orm";

import { residentialProxies } from "@/db/schema";

import { db } from "./db";
import { ensureDefaultProject } from "./projects";
import type { ResidentialProxyItem } from "./types";

// 单条住宅线路的归属校验入口，和 getOwnedAccount 同一套思路
export const getOwnedProxy = async (userId: string, proxyId: string) => {
  const projectId = await ensureDefaultProject(userId);
  const rows = await db
    .select()
    .from(residentialProxies)
    .where(
      and(
        eq(residentialProxies.id, proxyId),
        eq(residentialProxies.projectId, projectId),
        isNull(residentialProxies.deletedAt)
      )
    )
    .limit(1);

  return rows[0] ?? null;
};

// 列表/详情出参：永远不带 passwordCipher，只告诉前端「有没有密码」（hasPassword 列取的是密文列本身）
export const proxyListColumns = {
  id: residentialProxies.id,
  label: residentialProxies.label,
  provider: residentialProxies.provider,
  country: residentialProxies.country,
  city: residentialProxies.city,
  host: residentialProxies.host,
  port: residentialProxies.port,
  protocol: residentialProxies.protocol,
  username: residentialProxies.username,
  hasPassword: residentialProxies.passwordCipher,
  status: residentialProxies.status,
  expiresAt: residentialProxies.expiresAt,
  note: residentialProxies.note,
  tags: residentialProxies.tags,
  createdAt: residentialProxies.createdAt,
  updatedAt: residentialProxies.updatedAt
};

export type ProxyListRow = {
  id: string;
  label: string;
  provider: string | null;
  country: string | null;
  city: string | null;
  host: string;
  port: number;
  protocol: string;
  username: string | null;
  hasPassword: string | null;
  status: string;
  expiresAt: Date | null;
  note: string | null;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
};

export const rowToProxyItem = (row: ProxyListRow): ResidentialProxyItem => ({
  id: row.id,
  label: row.label,
  provider: row.provider,
  country: row.country,
  city: row.city,
  host: row.host,
  port: row.port,
  protocol: row.protocol,
  username: row.username,
  hasPassword: Boolean(row.hasPassword),
  status: row.status,
  expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
  note: row.note,
  tags: row.tags,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString()
});