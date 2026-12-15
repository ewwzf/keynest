import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// 加密格式：[1 字节版本][12 字节 IV][16 字节 GCM tag][密文]，整体 base64。
// 版本字节是给以后换算法/换主密钥留的位置：解密时按它选实现，而不是靠猜。

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HKDF_INFO = Buffer.from("keynest/v1");

/** 校验并解析主密钥：必须是 base64 编码的 32 字节 */
export const parseMasterKey = (raw: string | undefined, name = "MASTER_KEY"): Buffer => {
  if (!raw) throw new Error(`${name} 未配置`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`${name} 必须是 32 字节（base64 编码）`);
  return key;
};

const readMasterKey = (): Buffer => parseMasterKey(process.env.MASTER_KEY);

// 用 HKDF 从主密钥派生「账号级」密钥。
// 好处是每条密文的密钥都跟账号绑定：AAD 里再绑 fieldKey，把 B 账号的密文搬到 A 账号下会直接解密失败。
const deriveAccountKey = (masterKey: Buffer, accountId: string): Buffer =>
  Buffer.from(hkdfSync("sha256", masterKey, HKDF_INFO, Buffer.from(`account:${accountId}`), 32));

const aadFor = (accountId: string, fieldKey: string) => Buffer.from(`${accountId}:${fieldKey}:v${VERSION}`, "utf8");

/** 用显式传入的主密钥加密（主密钥轮换脚本用；业务代码用 encryptValue 即可） */
export const encryptValueWithKey = (masterKey: Buffer, plaintext: string, accountId: string, fieldKey: string): string => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", deriveAccountKey(masterKey, accountId), iv);
  cipher.setAAD(aadFor(accountId, fieldKey));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]).toString("base64");
};

/** 用显式传入的主密钥解密 */
export const decryptValueWithKey = (masterKey: Buffer, payload: string, accountId: string, fieldKey: string): string => {
  const buf = Buffer.from(payload, "base64");
  if (buf.length < 1 + IV_BYTES + TAG_BYTES) throw new Error("密文长度不合法");

  const version = buf[0];
  if (version !== VERSION) throw new Error(`不支持的密文版本: ${version}`);

  const iv = buf.subarray(1, 1 + IV_BYTES);
  const tag = buf.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const ciphertext = buf.subarray(1 + IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv("aes-256-gcm", deriveAccountKey(masterKey, accountId), iv);
  decipher.setAAD(aadFor(accountId, fieldKey));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
};

export const encryptValue = (plaintext: string, accountId: string, fieldKey: string): string =>
  encryptValueWithKey(readMasterKey(), plaintext, accountId, fieldKey);

export const decryptValue = (payload: string, accountId: string, fieldKey: string): string =>
  decryptValueWithKey(readMasterKey(), payload, accountId, fieldKey);

// 账号快照（版本历史）用固定 fieldKey 占位，避免和真实字段名撞车
export const SNAPSHOT_FIELD_KEY = "__snapshot__";

export const encryptSnapshot = (snapshot: unknown, accountId: string): string =>
  encryptValue(JSON.stringify(snapshot), accountId, SNAPSHOT_FIELD_KEY);

export const decryptSnapshot = <T>(payload: string, accountId: string): T =>
  JSON.parse(decryptValue(payload, accountId, SNAPSHOT_FIELD_KEY)) as T;

// 给 UI 用的掩码：不暴露长度，只表明「这里是密文」
export const maskSecret = (value: string | null | undefined): string => {
  if (!value) return "—";
  return "•".repeat(Math.min(Math.max(value.length, 8), 24));
};