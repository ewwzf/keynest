import { randomInt } from "node:crypto";
import argon2, { type HashOptions } from "argon2";

import { decryptValue, encryptValue } from "./crypto";

// 一次性恢复码：丢了验证器时的最后一条路。
// 单个码 8 位、32 个字符的字母表（去掉 0/O/1/I 这类抄错就废的字符），约 40 bit 熵。
// 库里只存 argon2 哈希，而且整份 JSON 再走一遍 AES-GCM——库被拖走也拿不到明文。

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
export const RECOVERY_CODE_COUNT = 10;

const CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

// 恢复码不是登录口令，不需要密码那么重的参数；10 个哈希逐个校验也要控制在半秒内
const HASH_OPTIONS: HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
};

const generateCode = (): string => {
  let raw = "";
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    raw += ALPHABET[randomInt(ALPHABET.length)];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
};

export const generateRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODE_COUNT }, generateCode);

// 用户可能抄成小写、漏了横线或多了空格；统一成 8 位大写再比对
export const normalizeRecoveryCode = (input: string): string =>
  input.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const isValidRecoveryCodeFormat = (input: string): boolean =>
  CODE_PATTERN.test(normalizeRecoveryCode(input));

export const hashRecoveryCodes = async (codes: string[]): Promise<string[]> =>
  Promise.all(codes.map((code) => argon2.hash(normalizeRecoveryCode(code), HASH_OPTIONS)));

// 校验并消耗一个恢复码：匹配返回「去掉这一条后的哈希数组」，不匹配返回 null。
// 故意不提前 break——不管匹配第几个、有没有匹配，都跑完 10 次哈希。
export const consumeRecoveryCode = async (hashes: string[], input: string): Promise<string[] | null> => {
  const normalized = normalizeRecoveryCode(input);
  if (!CODE_PATTERN.test(normalized)) return null;

  let matchedIndex = -1;
  for (let index = 0; index < hashes.length; index += 1) {
    const ok = await argon2.verify(hashes[index], normalized).catch(() => false);
    if (ok && matchedIndex === -1) matchedIndex = index;
  }

  if (matchedIndex === -1) return null;
  return hashes.filter((_, index) => index !== matchedIndex);
};

// 用 user:<id> 伪账号 + recovery 字段名派生密钥，和 TOTP 密钥共用现有加密实现
export const encryptRecoveryHashes = (userId: string, hashes: string[]): string =>
  encryptValue(JSON.stringify(hashes), `user:${userId}`, "recovery");

export const decryptRecoveryHashes = (userId: string, cipher: string): string[] => {
  const parsed: unknown = JSON.parse(decryptValue(cipher, `user:${userId}`, "recovery"));
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
};

// 只数剩余条数，不解出明文：状态页/服务页展示用
export const countRecoveryRemaining = (userId: string, cipher: string | null): number | null => {
  if (!cipher) return null;
  try {
    return decryptRecoveryHashes(userId, cipher).length;
  } catch {
    return null;
  }
};