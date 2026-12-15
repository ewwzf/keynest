import { z } from "zod";

import { ACCOUNT_STATUS } from "./catalog";

export const loginSchema = z.object({
  // 自用实例允许内网/本地域名（you@local 这种），所以不用 zod 的严格 email 校验
  email: z
    .string()
    .trim()
    .regex(/^[^\s@]+@[^\s@]+$/, "邮箱格式不对"),
  password: z.string().min(8, "密码至少 8 位")
});

export const accountFieldSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z][a-zA-Z0-9_.-]*$/, "字段名只能以字母开头，允许字母数字 _ . -"),
  label: z.string().max(80).nullish(),
  value: z.string().max(20000),
  isSecret: z.boolean().default(true)
});

export const createAccountSchema = z.object({
  title: z.string().min(1, "标题必填").max(120),
  category: z.string().min(1).max(32),
  username: z.string().max(200).nullish(),
  url: z.string().max(500).nullish(),
  notes: z.string().max(8000).nullish(),
  tags: z.array(z.string().min(1).max(32)).max(20).default([]),
  status: z.enum(ACCOUNT_STATUS).default("active"),
  favorite: z.boolean().default(false),
  fields: z.array(accountFieldSchema).max(50).default([])
});

export const updateAccountSchema = createAccountSchema.partial().extend({
  fields: z.array(accountFieldSchema).max(50).optional()
});

export const revealSchema = z.object({
  keys: z.array(z.string().min(1)).min(1).max(20)
});