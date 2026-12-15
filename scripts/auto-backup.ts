// 定时自动备份：把当前空间的数据导出成与网页端同格式的 .knbackup 加密备份。
//
// 用法（在 keynest 目录下）：
//   BACKUP_PASSPHRASE="至少8位的口令" npm run backup:auto
//   npm run backup:auto -- --project 工作空间 --dir backups --keep 14
//
// 口令来源：--passphrase 参数优先，其次环境变量 BACKUP_PASSPHRASE；不会写进任何日志。
// 默认备份「最早创建的空间」（即默认空间）；多空间时用 --project <名称|ID> 指定。
// 每次执行写一条 backup.auto 审计，并按文件名里的时间戳只保留最新 N 份。

import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { asc, eq } from "drizzle-orm";

import { projects, users } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { MIN_BACKUP_PASSPHRASE, encryptBackup } from "@/lib/backup";
import { BackupBuildError, buildBackupPayload } from "@/lib/backup-export";
import { db, pool } from "@/lib/db";

const argValue = (flag: string): string | undefined => {
  const index = process.argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
};

const stamp = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
};

const BACKUP_PREFIX = "keynest-backup-";
const BACKUP_SUFFIX = ".knbackup";

const main = async () => {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // 没有 .env.local 时依赖外部注入的环境变量
  }

  const passphrase = argValue("--passphrase") ?? process.env.BACKUP_PASSPHRASE ?? "";
  if (passphrase.length < MIN_BACKUP_PASSPHRASE) {
    throw new Error(
      `缺少备份口令：请设置环境变量 BACKUP_PASSPHRASE（至少 ${MIN_BACKUP_PASSPHRASE} 位）或传 --passphrase`
    );
  }

  const dirArg = argValue("--dir") ?? process.env.BACKUP_DIR ?? "backups";
  const outDir = path.resolve(process.cwd(), dirArg);

  const keepRaw = argValue("--keep") ?? process.env.BACKUP_KEEP ?? "14";
  const keep = Number(keepRaw);
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) {
    throw new Error(`--keep 需要是 1–365 的整数，当前是：${keepRaw}`);
  }

  // 选用户：个人自用默认库里的第一个用户；多用户实例可传 --user <邮箱>
  const emailArg = argValue("--user") ?? process.env.BACKUP_USER;
  const userRows = emailArg
    ? await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, emailArg.trim().toLowerCase())).limit(1)
    : await db.select({ id: users.id, email: users.email }).from(users).orderBy(asc(users.createdAt)).limit(1);
  const user = userRows[0];
  if (!user) throw new Error(emailArg ? `找不到用户：${emailArg}` : "数据库里还没有用户，先在网页端完成注册");

  // 选空间：--project 支持名称（不区分大小写）或 ID；不传则用最早创建的空间（默认空间）
  const projectArg = (argValue("--project") ?? process.env.BACKUP_PROJECT)?.trim();
  let project: { id: string; name: string } | undefined;
  if (projectArg) {
    const found = await db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(eq(projects.ownerId, user.id));
    project = found.find(
      (item) => item.id === projectArg || item.name.toLowerCase() === projectArg.toLowerCase()
    );
    if (!project) {
      throw new Error(`找不到空间「${projectArg}」。可用空间：${found.map((item) => item.name).join("、") || "（无）"}`);
    }
  } else {
    const found = await db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(eq(projects.ownerId, user.id))
      .orderBy(asc(projects.createdAt), asc(projects.id))
      .limit(1);
    project = found[0];
    if (!project) throw new Error("这个用户还没有任何空间，先在网页端登录一次即可自动创建默认空间");
  }

  let bundle;
  try {
    bundle = await buildBackupPayload(project.id);
  } catch (error) {
    if (error instanceof BackupBuildError) throw new Error(error.message);
    throw error;
  }

  const backup = encryptBackup(bundle.payload, passphrase);
  const now = new Date();
  const filename = `${BACKUP_PREFIX}${stamp(now)}${BACKUP_SUFFIX}`;
  const filePath = path.join(outDir, filename);

  await mkdir(outDir, { recursive: true });
  const text = JSON.stringify(backup, null, 2);
  await writeFile(filePath, text, "utf8");

  // 清理旧备份：按文件名时间戳倒序，保留最新 keep 份
  const entries = await readdir(outDir);
  const backupFiles = entries
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_SUFFIX))
    .sort()
    .reverse();
  const toDelete = backupFiles.slice(keep);
  let pruned = 0;
  for (const name of toDelete) {
    try {
      await unlink(path.join(outDir, name));
      pruned += 1;
    } catch {
      // 单个旧文件删不掉不影响本次备份
    }
  }

  await recordAudit({
    actorId: user.id,
    action: "backup.auto",
    metadata: {
      file: filename,
      projectId: project.id,
      projectName: project.name,
      accounts: bundle.accounts,
      fields: bundle.fields,
      proxies: bundle.proxies,
      keep,
      pruned
    }
  });

  const size = (await stat(filePath)).size;
  const kb = (size / 1024).toFixed(1);
  console.log("✓ 自动备份完成");
  console.log(`  空间：${project.name}（${user.email}）`);
  console.log(`  文件：${filePath}（${kb} KB）`);
  console.log(`  内容：${bundle.accounts} 个账号 · ${bundle.fields} 个字段 · ${bundle.proxies} 条住宅线路`);
  console.log(`  保留：最新 ${keep} 份，本次清理旧备份 ${pruned} 个`);
};

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (error) => {
    console.error(`自动备份失败：${error instanceof Error ? error.message : String(error)}`);
    await pool.end().catch(() => undefined);
    process.exit(1);
  });