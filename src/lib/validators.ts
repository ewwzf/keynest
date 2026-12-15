import { z } from "zod";

import { ACCOUNT_STATUS, CATEGORIES } from "./catalog";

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

// 基础形状里不放 default：否则 partial() 之后缺省的键仍会被填成默认值（例如只改收藏时把 tags 清空、status 重置成 active）
const accountBaseSchema = z.object({
  title: z.string().min(1, "标题必填").max(120),
  category: z.string().min(1).max(32),
  username: z.string().max(200).nullish(),
  url: z.string().max(500).nullish(),
  notes: z.string().max(8000).nullish(),
  tags: z.array(z.string().min(1).max(32)).max(20),
  status: z.enum(ACCOUNT_STATUS),
  favorite: z.boolean(),
  fields: z.array(accountFieldSchema).max(50)
});

export const createAccountSchema = accountBaseSchema.extend({
  tags: z.array(z.string().min(1).max(32)).max(20).default([]),
  status: z.enum(ACCOUNT_STATUS).default("active"),
  favorite: z.boolean().default(false),
  fields: z.array(accountFieldSchema).max(50).default([])
});

export const updateAccountSchema = accountBaseSchema.partial();

export const revealSchema = z.object({
  keys: z.array(z.string().min(1)).min(1).max(20)
});

// ---------- 配置 ----------
export const configPatchSchema = z.object({
  workspaceName: z.string().trim().min(1, "工作台名称不能为空").max(40, "工作台名称最多 40 个字").optional(),
  defaultCategory: z
    .string()
    .refine((value) => CATEGORIES.some((category) => category.id === value), "分类不存在")
    .optional(),
  defaultSort: z.enum(["recent", "name", "fields"]).optional(),
  sessionHours: z
    .number()
    .int("会话时长必须是整数小时")
    .min(1, "会话时长至少 1 小时")
    .max(168, "会话时长最多 168 小时（7 天）")
    .optional(),
  defaultProxyProtocol: z.enum(["socks5", "http", "https"]).optional(),
  residentialService: z.boolean().optional()
});

export const serviceToggleSchema = z.object({
  residential: z.boolean()
});

// ---------- 静态住宅 ----------
const proxyBaseSchema = {
  label: z.string().trim().min(1, "线路名称必填").max(80, "线路名称最多 80 个字"),
  provider: z.string().trim().max(80).nullish(),
  country: z.string().trim().max(40).nullish(),
  city: z.string().trim().max(60).nullish(),
  host: z
    .string()
    .trim()
    .min(1, "主机地址必填")
    .max(200)
    .regex(/^[a-zA-Z0-9._:-]+$/, "主机地址只允许字母、数字、点、横线、下划线和冒号"),
  port: z.coerce
    .number()
    .int("端口必须是整数")
    .min(1, "端口范围 1–65535")
    .max(65535, "端口范围 1–65535"),
  protocol: z.enum(["socks5", "http", "https"]),
  username: z.string().trim().max(120).nullish(),
  // 密码只在写接口出现；读接口永远不返回，明文走 reveal
  password: z.string().max(500).nullish(),
  status: z.enum(["active", "standby", "disabled"]),
  // 前端传 YYYY-MM-DD，这里统一解析成 Date | null
  expiresAt: z.string().trim().max(40).nullish(),
  note: z.string().max(2000).nullish(),
  tags: z.array(z.string().trim().min(1).max(32)).max(20)
};

// 同样：default 只放在 create 上，update 缺省的键保持 undefined，不把未提交的字段改回默认值
export const createProxySchema = z.object({
  ...proxyBaseSchema,
  protocol: z.enum(["socks5", "http", "https"]).default("socks5"),
  status: z.enum(["active", "standby", "disabled"]).default("active"),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).default([])
});
export const updateProxySchema = z.object(proxyBaseSchema).partial();