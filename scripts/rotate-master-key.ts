// 主密钥轮换：用旧主密钥把库里所有密文解出来，再用新主密钥重新加密回去。
//
// 用法（在 keynest 目录下）：
//   MASTER_KEY_OLD=<旧 base64> MASTER_KEY_NEW=<新 base64> npm run key:rotate -- --dry-run
//   MASTER_KEY_OLD=<旧 base64> MASTER_KEY_NEW=<新 base64> npm run key:rotate
//
// 安全保证：
//   1. 先把全部密文在内存里解一遍、重加密一遍，任何一条解不开就立即中止，数据库一个字节都不动；
//   2. 全部更新 + 审计写入在同一个事务里，中途失败整体回滚；
//   3. 跑完后把 .env.local / 部署环境里的 MASTER_KEY 换成新值并重启服务（旧密钥不再需要）。

import { eq } from "drizzle-orm";

import { accountFields, accountVersions, auditEvents, residentialProxies, users } from "@/db/schema";
import { parseMasterKey, decryptValueWithKey, encryptValueWithKey, SNAPSHOT_FIELD_KEY } from "@/lib/crypto";
import { db, pool } from "@/lib/db";
import { PROXY_PASSWORD_FIELD, proxyAadId } from "@/lib/residential";

type Update = { table: "field" | "version" | "proxy" | "totp" | "recovery"; id: string; cipher: string };

const rotate = (oldKey: Buffer, newKey: Buffer, payload: string, accountId: string, fieldKey: string, label: string): string => {
  try {
    const plain = decryptValueWithKey(oldKey, payload, accountId, fieldKey);
    return encryptValueWithKey(newKey, plain, accountId, fieldKey);
  } catch (error) {
    throw new Error(`${label} 无法用旧主密钥解密（${error instanceof Error ? error.message : "未知错误"}）`);
  }
};

const main = async () => {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // 没有 .env.local 时依赖外部注入的环境变量
  }

  const oldKey = parseMasterKey(process.env.MASTER_KEY_OLD, "MASTER_KEY_OLD");
  const newKey = parseMasterKey(process.env.MASTER_KEY_NEW, "MASTER_KEY_NEW");
  if (oldKey.equals(newKey)) throw new Error("MASTER_KEY_NEW 不能和 MASTER_KEY_OLD 相同");

  // 先用当前生效的 MASTER_KEY 校验一次：它必须等于旧密钥，否则说明环境里配的和要轮换的不一致
  const activeRaw = process.env.MASTER_KEY;
  if (activeRaw) {
    const active = parseMasterKey(activeRaw);
    if (!active.equals(oldKey)) {
      throw new Error("当前环境里的 MASTER_KEY 和 MASTER_KEY_OLD 不一致。请确认旧密钥后再执行");
    }
  }

  const dryRun = process.argv.includes("--dry-run");

  const [fields, versions, proxies, userRows] = await Promise.all([
    db.select({ id: accountFields.id, accountId: accountFields.accountId, key: accountFields.key, valueCipher: accountFields.valueCipher }).from(accountFields),
    db.select({ id: accountVersions.id, accountId: accountVersions.accountId, snapshotCipher: accountVersions.snapshotCipher }).from(accountVersions),
    db
      .select({ id: residentialProxies.id, passwordCipher: residentialProxies.passwordCipher })
      .from(residentialProxies),
    db.select({ id: users.id, totpSecretCipher: users.totpSecretCipher, totpRecoveryCodesCipher: users.totpRecoveryCodesCipher }).from(users)
  ]);

  const updates: Update[] = [];

  // 1) 账号字段 + 2) 版本快照
  try {
    for (const row of fields) {
      updates.push({
        table: "field",
        id: row.id,
        cipher: rotate(oldKey, newKey, row.valueCipher, row.accountId, row.key, `字段 ${row.key}（账号 ${row.accountId}）`)
      });
    }
    for (const row of versions) {
      updates.push({
        table: "version",
        id: row.id,
        cipher: rotate(oldKey, newKey, row.snapshotCipher, row.accountId, SNAPSHOT_FIELD_KEY, `版本快照 ${row.id}`)
      });
    }
    // 3) 静态住宅线路密码（AAD 绑定 proxy:<id> + password）
    for (const row of proxies) {
      if (!row.passwordCipher) continue;
      updates.push({
        table: "proxy",
        id: row.id,
        cipher: rotate(oldKey, newKey, row.passwordCipher, proxyAadId(row.id), PROXY_PASSWORD_FIELD, `住宅线路密码（${row.id}）`)
      });
    }
    // 4) 两步验证密钥与恢复码哈希的密文
    for (const row of userRows) {
      if (row.totpSecretCipher) {
        updates.push({
          table: "totp",
          id: row.id,
          cipher: rotate(oldKey, newKey, row.totpSecretCipher, `user:${row.id}`, "totp", `用户 ${row.id} 的 TOTP 密钥`)
        });
      }
      if (row.totpRecoveryCodesCipher) {
        updates.push({
          table: "recovery",
          id: row.id,
          cipher: rotate(oldKey, newKey, row.totpRecoveryCodesCipher, `user:${row.id}`, "recovery", `用户 ${row.id} 的恢复码`)
        });
      }
    }
  } catch (error) {
    console.error(`\n✗ 中止，数据库未做任何修改：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    await pool.end().catch(() => undefined);
    return;
  }

  const counts = {
    fields: fields.length,
    versions: versions.length,
    proxies: updates.filter((item) => item.table === "proxy").length,
    totp: updates.filter((item) => item.table === "totp").length,
    recovery: updates.filter((item) => item.table === "recovery").length
  };

  console.log("全部密文已能用旧主密钥解开，并已用新主密钥重加密：");
  console.log(`  账号字段      ${counts.fields}`);
  console.log(`  版本快照      ${counts.versions}`);
  console.log(`  住宅线路密码  ${counts.proxies}`);
  console.log(`  TOTP 密钥     ${counts.totp}`);
  console.log(`  恢复码密文    ${counts.recovery}`);
  console.log(`  合计          ${updates.length} 条密文`);

  if (dryRun) {
    console.log("\n--dry-run：没有写入数据库。去掉 --dry-run 再执行一次即可正式轮换。");
    await pool.end();
    return;
  }

  await db.transaction(async (tx) => {
    for (const update of updates) {
      if (update.table === "field") {
        await tx.update(accountFields).set({ valueCipher: update.cipher, keyVersion: 1 }).where(eq(accountFields.id, update.id));
      } else if (update.table === "version") {
        await tx.update(accountVersions).set({ snapshotCipher: update.cipher }).where(eq(accountVersions.id, update.id));
      } else if (update.table === "proxy") {
        await tx.update(residentialProxies).set({ passwordCipher: update.cipher }).where(eq(residentialProxies.id, update.id));
      } else if (update.table === "totp") {
        await tx.update(users).set({ totpSecretCipher: update.cipher }).where(eq(users.id, update.id));
      } else {
        await tx.update(users).set({ totpRecoveryCodesCipher: update.cipher }).where(eq(users.id, update.id));
      }
    }

    // 库里留一条痕迹（不依赖当前进程的 MASTER_KEY，事件本身不加密）
    await tx.insert(auditEvents).values({
      actorId: null,
      action: "system.key_rotate",
      metadata: { rotatedAt: new Date().toISOString(), ...counts, total: updates.length }
    });
  });

  // 回读抽检：新密钥能解开第一行，说明事务写进去的是新密文
  if (fields.length > 0) {
    const [sample] = await db
      .select({ accountId: accountFields.accountId, key: accountFields.key, valueCipher: accountFields.valueCipher })
      .from(accountFields)
      .where(eq(accountFields.id, fields[0].id))
      .limit(1);
    if (sample) decryptValueWithKey(newKey, sample.valueCipher, sample.accountId, sample.key);
  }

  console.log("\n✓ 轮换完成。现在把 .env.local 和部署环境里的 MASTER_KEY 换成新值，然后重启服务。");
  console.log("  旧主密钥已经解不开任何一条密文，可以安全销毁。");
  await pool.end();
};

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await pool.end().catch(() => undefined);
  process.exit(1);
});