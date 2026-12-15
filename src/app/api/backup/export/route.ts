import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { users } from "@/db/schema";
import { clientIp, recordAudit } from "@/lib/audit";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { MIN_BACKUP_PASSPHRASE, encryptBackup } from "@/lib/backup";
import {
  BackupBuildError,
  buildBackupPayload,
  collectExportAccounts,
  collectExportProxies
} from "@/lib/backup-export";
import { db } from "@/lib/db";
import { ensureDefaultProject } from "@/lib/projects";
import { buildChromeCsv, buildKeynestCsv } from "@/lib/transfer";

const bodySchema = z.discriminatedUnion("format", [
  z.object({
    format: z.literal("encrypted"),
    passphrase: z.string().min(MIN_BACKUP_PASSPHRASE, `备份口令至少 ${MIN_BACKUP_PASSPHRASE} 位`).max(200, "口令太长")
  }),
  z.object({
    format: z.literal("csv"),
    flavor: z.enum(["keynest", "chrome"]).default("keynest"),
    // 明文导出必须再输一次登录密码，防止 session 被借用后直接把全库拖走
    password: z.string().min(1, "请输入登录密码")
  })
]);

const stamp = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
};

export const POST = async (request: Request) => {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: "未登录" }, { status: 401 });
    throw error;
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 });
  }

  const payload = parsed.data;
  const projectId = await ensureDefaultProject(userId);

  if (payload.format === "csv") {
    const found = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const passwordOk = found[0] ? await argon2.verify(found[0].passwordHash, payload.password) : false;
    if (!passwordOk) {
      return NextResponse.json({ error: "登录密码不正确" }, { status: 403 });
    }
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent");

  if (payload.format === "csv") {
    try {
      const { exportAccounts, fieldCount } = await collectExportAccounts(projectId);
      const content = payload.flavor === "keynest" ? buildKeynestCsv(exportAccounts) : buildChromeCsv(exportAccounts);
      await recordAudit({
        actorId: userId,
        action: "backup.export",
        ip,
        userAgent,
        metadata: { format: "csv", flavor: payload.flavor, accounts: exportAccounts.length, fields: fieldCount }
      });
      return NextResponse.json({
        filename: `keynest-export-${stamp()}.csv`,
        mime: "text/csv;charset=utf-8",
        content
      });
    } catch (error) {
      if (error instanceof BackupBuildError) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      throw error;
    }
  }

  try {
    // 一次性把所有明文解出来；任何一条解不开都中止，避免导出半份备份
    const { payload: backupPayload, accounts, fields, proxies } = await buildBackupPayload(projectId);
    const backup = encryptBackup(backupPayload, payload.passphrase);

    await recordAudit({
      actorId: userId,
      action: "backup.export",
      ip,
      userAgent,
      metadata: {
        format: "encrypted",
        accounts,
        fields,
        proxies
      }
    });

    return NextResponse.json({
      filename: `keynest-backup-${stamp()}.knbackup`,
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(backup, null, 2)
    });
  } catch (error) {
    if (error instanceof BackupBuildError) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    throw error;
  }
};