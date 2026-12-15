import { createHmac, randomBytes } from "node:crypto";

// RFC 6238 TOTP（SHA1 / 6 位 / 30 秒），不引第三方库：
// 这套算法二十年没变过，自己写 60 行比引一个包更好审计。

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const base32Encode = (buffer: Buffer): string => {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];

  return output;
};

export const base32Decode = (input: string): Buffer => {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
};

export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

const hotp = (key: Buffer, counter: number): string => {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));

  const digest = createHmac("sha1", key).update(message).digest();
  // 动态截断：取最后一个字节的低 4 位作为偏移
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];

  return String(binary % 1_000_000).padStart(6, "0");
};

export const STEP_SECONDS = 30;

export const generateTotp = (secret: string, at: number = Date.now()): string =>
  hotp(base32Decode(secret), Math.floor(at / 1000 / STEP_SECONDS));

// window=1 表示容忍前后各一个时间步（±30 秒），只为止住设备间几十秒的时钟漂移
export const verifyTotp = (secret: string, code: string, window = 1): boolean => {
  const normalized = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;

  const key = base32Decode(secret);
  if (key.length === 0) return false;

  const step = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (let offset = -window; offset <= window; offset += 1) {
    if (hotp(key, step + offset) === normalized) return true;
  }
  return false;
};

export const otpauthUri = (account: string, secret: string, issuer = "Keynest"): string =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}` +
  `?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;

// 给界面用的分组显示：XXXX XXXX XXXX ...
export const groupSecret = (secret: string): string => secret.replace(/(.{4})/g, "$1 ").trim();