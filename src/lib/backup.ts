// 加密备份格式（.knbackup）：用口令经 scrypt 派生密钥，AES-256-GCM 加密整个备份载荷。
// 只在服务端（Node 运行时）使用；格式常量与类型在 transfer.ts 里，客户端也能引。

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

import { BACKUP_FORMAT, BACKUP_VERSION, type BackupFile } from "./transfer";

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const IV_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from(`keynest-backup:v${BACKUP_VERSION}`, "utf8");

export type BackupAccount = {
  title: string;
  category: string;
  status: string;
  favorite: boolean;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  createdAt?: string;
  updatedAt?: string;
  fields: { key: string; label: string | null; value: string; isSecret: boolean }[];
};

export type BackupProxy = {
  label: string;
  provider: string | null;
  country: string | null;
  city: string | null;
  host: string;
  port: number;
  protocol: string;
  username: string | null;
  password: string | null;
  status: string;
  expiresAt: string | null;
  note: string | null;
  tags: string[];
  createdAt?: string;
  updatedAt?: string;
};

export type BackupPayload = {
  exportedAt: string;
  workspaceName?: string;
  accounts: BackupAccount[];
  proxies: BackupProxy[];
};

export const MIN_BACKUP_PASSPHRASE = 8;

export const encryptBackup = (payload: BackupPayload, passphrase: string): BackupFile => {
  if (passphrase.length < MIN_BACKUP_PASSPHRASE) {
    throw new Error(`备份口令至少 ${MIN_BACKUP_PASSPHRASE} 位`);
  }
  const salt = randomBytes(16);
  const key = scryptSync(passphrase, salt, 32, SCRYPT);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    kdf: { algorithm: "scrypt", N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: salt.toString("base64") },
    cipher: { algorithm: "aes-256-gcm", iv: iv.toString("base64"), tag: tag.toString("base64") },
    data: ciphertext.toString("base64")
  };
};

export class BackupDecryptError extends Error {}

export const decryptBackup = (raw: unknown, passphrase: string): BackupPayload => {
  if (!raw || typeof raw !== "object") throw new BackupDecryptError("备份文件不是有效的 JSON");
  const file = raw as Partial<BackupFile>;
  if (file.format !== BACKUP_FORMAT) throw new BackupDecryptError("不是 Keynest 加密备份文件");
  if (file.version !== BACKUP_VERSION) {
    throw new BackupDecryptError(`不支持的备份版本：${String(file.version)}（当前只认 v${BACKUP_VERSION}）`);
  }
  if (!file.kdf || file.kdf.algorithm !== "scrypt" || !file.kdf.salt || !file.cipher || !file.data) {
    throw new BackupDecryptError("备份文件缺少加密参数");
  }
  // 只信任文件头里记录的 scrypt 参数，但限定在合理范围内，避免被恶意文件拖死
  const N = Number(file.kdf.N);
  const r = Number(file.kdf.r);
  const p = Number(file.kdf.p);
  if (!Number.isInteger(N) || N < 1024 || N > 1 << 20 || !Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) {
    throw new BackupDecryptError("备份文件的 KDF 参数不合法");
  }
  if (N > 1 << 16) throw new BackupDecryptError("备份文件的 KDF 参数超出允许范围");

  let key: Buffer;
  try {
    key = scryptSync(passphrase, Buffer.from(file.kdf.salt, "base64"), 32, {
      N,
      r,
      p,
      maxmem: Math.max(SCRYPT.maxmem, 128 * N * r * 2)
    });
  } catch {
    throw new BackupDecryptError("备份文件的 KDF 参数无法执行");
  }

  try {
    const iv = Buffer.from(file.cipher.iv ?? "", "base64");
    const tag = Buffer.from(file.cipher.tag ?? "", "base64");
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error("iv/tag 长度不对");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(Buffer.from(file.data, "base64")), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(plaintext) as Partial<BackupPayload>;
    return {
      exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : new Date().toISOString(),
      workspaceName: typeof parsed.workspaceName === "string" ? parsed.workspaceName : undefined,
      accounts: Array.isArray(parsed.accounts) ? (parsed.accounts as BackupAccount[]) : [],
      proxies: Array.isArray(parsed.proxies) ? (parsed.proxies as BackupProxy[]) : []
    };
  } catch {
    // 口令错误和文件被改都会在这里失败（GCM 校验失败），不区分具体原因
    throw new BackupDecryptError("口令不正确，或者备份文件已损坏");
  }
};