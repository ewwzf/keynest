import { relations, sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

// 所有时间列都用 timestamptz：这台机器和将来的容器可能不在同一个时区，裸 timestamp 迟早出事。

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    // TOTP 密钥按字段加密存，不落明文。MVP 先留列，登录流程后续接。
    totpSecretCipher: text("totp_secret_cipher"),
    // 一次性恢复码：argon2 哈希数组的 JSON，再用 AES-GCM 加密。明文只在生成那一刻出现一次。
    totpRecoveryCodesCipher: text("totp_recovery_codes_cipher"),
    // 恢复码使用提醒：上一轮生成以来用了几次、最后一次是什么时候、用户什么时候点过「知道了」
    recoveryUsedCount: integer("recovery_used_count").notNull().default(0),
    recoveryLastUsedAt: timestamp("recovery_last_used_at", { withTimezone: true }),
    recoveryAlertDismissedAt: timestamp("recovery_alert_dismissed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true })
  },
  (table) => [uniqueIndex("users_email_key").on(table.email)]
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("projects_owner_idx").on(table.ownerId)]
);

// 账号主体。值不在这一行上：密文全部落在 account_fields。
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // ai | email | cloud | social | dev | payment | server | other
    category: text("category").notNull().default("other"),
    username: text("username"),
    url: text("url"),
    notes: text("notes"),
    tags: text("tags").array().notNull().default([]),
    // active | expiring | expired | disabled
    status: text("status").notNull().default("active"),
    favorite: boolean("favorite").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true })
  },
  (table) => [
    index("accounts_project_idx").on(table.projectId),
    index("accounts_category_idx").on(table.category),
    // 列表默认按「未删除」过滤，部分索引让这个条件走索引
    index("accounts_alive_idx").on(table.projectId, table.updatedAt),
    // 搜索增强：pg_trgm GIN 索引让 ILIKE '%token%' 走索引
    index("accounts_title_trgm_idx").using("gin", sql`${table.title} gin_trgm_ops`),
    index("accounts_username_trgm_idx").using("gin", sql`${table.username} gin_trgm_ops`),
    index("accounts_url_trgm_idx").using("gin", sql`${table.url} gin_trgm_ops`),
    index("accounts_notes_trgm_idx").using("gin", sql`${table.notes} gin_trgm_ops`),
    index("accounts_tags_gin_idx").using("gin", table.tags)
  ]
);

// 一条账号下的一个字段。valueCipher 是 base64（[1B 版本][12B iv][16B tag][密文]）。
export const accountFields = pgTable(
  "account_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label"),
    valueCipher: text("value_cipher").notNull(),
    isSecret: boolean("is_secret").notNull().default(true),
    keyVersion: integer("key_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("account_fields_account_key").on(table.accountId, table.key),
    index("account_fields_account_idx").on(table.accountId)
  ]
);

// 账号级快照：每次更新写一整份加密快照，用于回溯「上周这个密码是什么」。
export const accountVersions = pgTable(
  "account_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshotCipher: text("snapshot_cipher").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [uniqueIndex("account_versions_account_version").on(table.accountId, table.version)]
);

// 审计：谁、什么时候、看了哪个账号的哪个字段。reveal 是唯一出口，必须留痕。
export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    fieldKey: text("field_key"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index("audit_events_created_idx").on(table.createdAt),
    index("audit_events_account_idx").on(table.accountId)
  ]
);

// 静态住宅代理线路：账号/密码和账号字段一样只落密文（AES-GCM，AAD 绑定 proxy:<id>），
// 明文同样只有 reveal 接口一个出口，并且必须写审计。
export const residentialProxies = pgTable(
  "residential_proxies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    provider: text("provider"),
    country: text("country"),
    city: text("city"),
    host: text("host").notNull(),
    port: integer("port").notNull(),
    // socks5 | http | https
    protocol: text("protocol").notNull().default("socks5"),
    username: text("username"),
    passwordCipher: text("password_cipher"),
    // active | standby | disabled | expired
    status: text("status").notNull().default("active"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    note: text("note"),
    tags: text("tags").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true })
  },
  (table) => [
    index("residential_project_idx").on(table.projectId),
    index("residential_alive_idx").on(table.projectId, table.updatedAt)
  ]
);

// 工作台级配置（kv）：配置项很少、每种类型不同，用 jsonb 存值比给每项开列更耐改。
export const appConfig = pgTable(
  "app_config",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [primaryKey({ columns: [table.projectId, table.key] })]
);

// 限流计数器：登录 / TOTP 的尝试次数落库，进程重启或多实例时不再归零。
// 单条原子 upsert 维护 count 与 window_started_at，过期自动开新窗口。
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("rate_limits_window_idx").on(table.windowStartedAt)]
);

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects)
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  accounts: many(accounts)
}));

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  project: one(projects, { fields: [accounts.projectId], references: [projects.id] }),
  fields: many(accountFields),
  versions: many(accountVersions)
}));

export const accountFieldsRelations = relations(accountFields, ({ one }) => ({
  account: one(accounts, { fields: [accountFields.accountId], references: [accounts.id] })
}));

export type User = typeof users.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type AccountField = typeof accountFields.$inferSelect;
export type AuditEvent = typeof auditEvents.$inferSelect;
export type ResidentialProxy = typeof residentialProxies.$inferSelect;
export type AppConfigRow = typeof appConfig.$inferSelect;