import argon2 from "argon2";
import { eq } from "drizzle-orm";

import { accountFields, accountVersions, accounts, projects, users } from "@/db/schema";
import { encryptSnapshot, encryptValue } from "@/lib/crypto";
import { db, pool } from "@/lib/db";

// 本地演示数据。往真实保险箱里塞假密钥没有意义，所以这些值一眼能看出是样例。
type SeedField = { key: string; label: string; value: string; isSecret?: boolean };
type SeedAccount = {
  title: string;
  category: string;
  username?: string;
  url?: string;
  notes?: string;
  tags: string[];
  favorite?: boolean;
  status?: string;
  fields: SeedField[];
};

const SEED_ACCOUNTS: SeedAccount[] = [
  {
    title: "OpenAI 主账号",
    category: "ai",
    username: "you@example.com",
    url: "https://platform.openai.com",
    notes: "主账号，绑定了公司卡。注意 org 级别的用量上限。",
    tags: ["主力", "已付费"],
    favorite: true,
    fields: [
      { key: "apiKey", label: "API Key", value: "sk-proj-sample-000000000000000000000000" },
      { key: "orgId", label: "Organization ID", value: "org-sample0000000000000000", isSecret: false },
      { key: "baseUrl", label: "Base URL", value: "https://api.openai.com/v1", isSecret: false },
      { key: "monthlyBudget", label: "月度额度", value: "$200", isSecret: false }
    ]
  },
  {
    title: "Claude Team",
    category: "ai",
    username: "you@example.com",
    url: "https://console.anthropic.com",
    tags: ["团队版"],
    fields: [
      { key: "apiKey", label: "API Key", value: "sk-ant-sample-000000000000000000000000" },
      { key: "workspaceId", label: "Workspace ID", value: "wrkspc_sample", isSecret: false }
    ]
  },
  {
    title: "Gmail 工作邮箱",
    category: "email",
    username: "work@example.com",
    url: "https://mail.google.com",
    notes: "开了两步验证，应用专用密码给家里的邮件客户端用。",
    tags: ["主力", "2FA"],
    fields: [
      { key: "password", label: "密码", value: "sample-password-123" },
      { key: "recoveryEmail", label: "备用邮箱", value: "backup@example.com", isSecret: false },
      { key: "appPassword", label: "应用专用密码", value: "abcd efgh ijkl mnop" },
      { key: "totpSecret", label: "TOTP 密钥", value: "JBSWY3DPEHPK3PXP" }
    ]
  },
  {
    title: "Cloudflare",
    category: "cloud",
    username: "you@example.com",
    url: "https://dash.cloudflare.com",
    tags: ["域名", "DNS"],
    fields: [
      { key: "email", label: "登录邮箱", value: "you@example.com", isSecret: false },
      { key: "apiToken", label: "API Token", value: "cf-sample-token-0000000000000000" },
      { key: "accountId", label: "Account ID", value: "acc_sample00000000000000", isSecret: false }
    ]
  },
  {
    title: "GitHub",
    category: "dev",
    username: "demo-user",
    url: "https://github.com",
    tags: ["代码", "CI"],
    fields: [
      { key: "password", label: "密码", value: "sample-password-456" },
      { key: "token", label: "Personal Access Token", value: "ghp_sample0000000000000000000000000000" },
      { key: "sshKey", label: "SSH 私钥", value: "-----BEGIN OPENSSH PRIVATE KEY-----\nsample\n-----END OPENSSH PRIVATE KEY-----" }
    ]
  },
  {
    title: "阿里云 ECS",
    category: "server",
    username: "root",
    url: "https://ecs.console.aliyun.com",
    notes: "新加坡节点，跑着两个小服务。",
    tags: ["生产"],
    fields: [
      { key: "host", label: "IP", value: "47.0.0.1", isSecret: false },
      { key: "rootPassword", label: "root 密码", value: "sample-root-pass" },
      { key: "sshKey", label: "SSH 私钥", value: "-----BEGIN OPENSSH PRIVATE KEY-----\nsample\n-----END OPENSSH PRIVATE KEY-----" }
    ]
  },
  {
    title: "Stripe",
    category: "payment",
    username: "you@example.com",
    url: "https://dashboard.stripe.com",
    tags: ["收款"],
    fields: [
      { key: "publishableKey", label: "Publishable Key", value: "pk_test_sample", isSecret: false },
      { key: "secretKey", label: "Secret Key", value: "sk_test_sample00000000000000000000" },
      { key: "webhookSecret", label: "Webhook Secret", value: "whsec_sample0000000000000000" }
    ]
  },
  {
    title: "X / Twitter",
    category: "social",
    username: "@demo_user",
    url: "https://x.com",
    tags: ["发布"],
    fields: [
      { key: "password", label: "密码", value: "sample-password-789" },
      { key: "totpSecret", label: "TOTP 密钥", value: "GEZDGNBVGY3TQOJQ" }
    ]
  }
];

const main = async () => {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // 没有 .env.local 时依赖外部注入的环境变量
  }

  const email = (process.env.SEED_EMAIL ?? "you@local").toLowerCase();
  const password = process.env.SEED_PASSWORD ?? "changeme123";
  const reset = process.argv.includes("--reset");

  if (password.length < 8) throw new Error("SEED_PASSWORD 至少 8 位");

  let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

  if (user && reset) {
    // 级联删除：项目 -> 账号 -> 字段/版本
    await db.delete(projects).where(eq(projects.ownerId, user.id));
    console.log(`已清空 ${email} 的旧数据`);
  }

  if (!user) {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    [user] = await db.insert(users).values({ email, passwordHash }).returning();
    console.log(`已创建用户 ${email}`);
  } else if (!reset) {
    const existing = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.projectId, user.id)).limit(1);
    if (existing.length > 0) {
      console.log(`用户 ${email} 已有数据，跳过。要重置请加 --reset`);
      await pool.end();
      return;
    }
  }

  let [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.ownerId, user.id))
    .limit(1);

  if (!project) {
    [project] = await db.insert(projects).values({ ownerId: user.id, name: "默认空间" }).returning();
  }

  for (const seed of SEED_ACCOUNTS) {
    const [account] = await db
      .insert(accounts)
      .values({
        projectId: project.id,
        title: seed.title,
        category: seed.category,
        username: seed.username ?? null,
        url: seed.url ?? null,
        notes: seed.notes ?? null,
        tags: seed.tags,
        status: seed.status ?? "active",
        favorite: seed.favorite ?? false
      })
      .returning();

    await db.insert(accountFields).values(
      seed.fields.map((field) => ({
        accountId: account.id,
        key: field.key,
        label: field.label,
        valueCipher: encryptValue(field.value, account.id, field.key),
        isSecret: field.isSecret ?? true
      }))
    );

    await db.insert(accountVersions).values({
      accountId: account.id,
      version: 1,
      snapshotCipher: encryptSnapshot(
        {
          title: seed.title,
          category: seed.category,
          username: seed.username ?? null,
          url: seed.url ?? null,
          notes: seed.notes ?? null,
          tags: seed.tags,
          status: seed.status ?? "active",
          fields: seed.fields.map((field) => ({
            key: field.key,
            label: field.label ?? null,
            value: field.value,
            isSecret: field.isSecret ?? true
          }))
        },
        account.id
      ),
      createdBy: user.id
    });

    console.log(`  + ${seed.title}（${seed.fields.length} 个字段）`);
  }

  console.log(`\n完成：${SEED_ACCOUNTS.length} 个账号。登录用 ${email} / ${password}`);
  await pool.end();
};

main().catch(async (error) => {
  console.error(error);
  await pool.end().catch(() => undefined);
  process.exit(1);
});