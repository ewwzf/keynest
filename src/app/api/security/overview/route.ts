import { and, desc, eq, gte, inArray, isNull, like, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { accountFields, accountVersions, accounts, auditEvents, residentialProxies, users } from "@/db/schema";
import { RISK_ACTIONS } from "@/lib/audit-labels";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { countRecoveryRemaining } from "@/lib/recovery";
import type { SecurityOverview, SecurityEventRow } from "@/lib/types";

const unauthorized = () => NextResponse.json({ error: "未登录" }, { status: 401 });

const toEventRow = (row: {
  id: string;
  action: string;
  createdAt: Date;
  ip: string | null;
  metadata: unknown;
}): SecurityEventRow => ({
  id: row.id,
  action: row.action,
  createdAt: row.createdAt.toISOString(),
  ip: row.ip,
  metadata: row.metadata ?? null
});

export const GET = async () => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized();
    throw error;
  }

  const projectId = await ensureDefaultProject(userId);
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const aliveAccount = and(eq(accounts.projectId, projectId), isNull(accounts.deletedAt));

  const [
    userRows,
    config,
    accountCountRows,
    fieldStatRows,
    versionRows,
    auditRows,
    proxyRows,
    risk24hRows,
    risk7dRows,
    logins7dRows,
    recoveryUsedRows,
    recentEventRows,
    recentLoginRows
  ] = await Promise.all([
    db
      .select({
        email: users.email,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
        totpSecretCipher: users.totpSecretCipher,
        totpRecoveryCodesCipher: users.totpRecoveryCodesCipher,
        recoveryUsedCount: users.recoveryUsedCount,
        recoveryLastUsedAt: users.recoveryLastUsedAt
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    getConfig(projectId),
    db.select({ n: sql<number>`count(*)::int` }).from(accounts).where(aliveAccount),
    db
      .select({
        total: sql<number>`count(*)::int`,
        secret: sql<number>`(count(*) filter (where ${accountFields.isSecret}))::int`
      })
      .from(accountFields)
      .innerJoin(accounts, eq(accountFields.accountId, accounts.id))
      .where(aliveAccount),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(accountVersions)
      .innerJoin(accounts, eq(accountVersions.accountId, accounts.id))
      .where(aliveAccount),
    db.select({ n: sql<number>`count(*)::int` }).from(auditEvents),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(residentialProxies)
      .where(and(eq(residentialProxies.projectId, projectId), isNull(residentialProxies.deletedAt))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditEvents)
      .where(and(inArray(auditEvents.action, [...RISK_ACTIONS]), gte(auditEvents.createdAt, dayAgo))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditEvents)
      .where(and(inArray(auditEvents.action, [...RISK_ACTIONS]), gte(auditEvents.createdAt, weekAgo))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditEvents)
      .where(and(eq(auditEvents.action, "auth.login"), gte(auditEvents.createdAt, weekAgo))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditEvents)
      .where(eq(auditEvents.action, "auth.totp_recovery_used")),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        createdAt: auditEvents.createdAt,
        ip: auditEvents.ip,
        metadata: auditEvents.metadata
      })
      .from(auditEvents)
      .where(or(like(auditEvents.action, "auth.%"), like(auditEvents.action, "security.%")))
      .orderBy(desc(auditEvents.createdAt))
      .limit(8),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        createdAt: auditEvents.createdAt,
        ip: auditEvents.ip,
        metadata: auditEvents.metadata
      })
      .from(auditEvents)
      .where(inArray(auditEvents.action, ["auth.login", "auth.logout"]))
      .orderBy(desc(auditEvents.createdAt))
      .limit(5)
  ]);

  const user = userRows[0];
  if (!user) return NextResponse.json({ error: "用户不存在" }, { status: 404 });

  const overview: SecurityOverview = {
    user: {
      email: user.email,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      totpEnabled: Boolean(user.totpSecretCipher),
      recoveryRemaining: countRecoveryRemaining(userId, user.totpRecoveryCodesCipher),
      recoveryUsedCount: user.recoveryUsedCount,
      recoveryLastUsedAt: user.recoveryLastUsedAt ? user.recoveryLastUsedAt.toISOString() : null
    },
    crypto: {
      algorithm: "AES-256-GCM",
      kdf: "HKDF-SHA256",
      version: "v1",
      keySource: "MASTER_KEY → HKDF(account:<id> / proxy:<id> / user:<id>)"
    },
    session: { hours: config.sessionHours },
    counts: {
      accounts: Number(accountCountRows[0]?.n ?? 0),
      fields: {
        total: Number(fieldStatRows[0]?.total ?? 0),
        secret: Number(fieldStatRows[0]?.secret ?? 0)
      },
      versions: Number(versionRows[0]?.n ?? 0),
      audit: Number(auditRows[0]?.n ?? 0),
      proxies: Number(proxyRows[0]?.n ?? 0)
    },
    risks: {
      last24h: Number(risk24hRows[0]?.n ?? 0),
      last7d: Number(risk7dRows[0]?.n ?? 0)
    },
    logins7d: Number(logins7dRows[0]?.n ?? 0),
    recoveryUsed: Number(recoveryUsedRows[0]?.n ?? 0),
    recentEvents: recentEventRows.map(toEventRow),
    recentLogins: recentLoginRows.map(toEventRow)
  };

  return NextResponse.json(overview);
};