# 架构文档

本文描述 Keynest 的整体结构、数据模型、加密设计、模块划分与关键请求流程。API 列表见 [API.md](./API.md)，安全模型与加固清单见 [SECURITY.md](../SECURITY.md)。

## 1. 设计取舍：为什么不直接 fork Infisical

项目早期尝试过基于 [Infisical](https://github.com/Infisical/infisical) 的 MIT 核心代码二次开发，最终结论是"拆楼成本"远大于自建：

- 698 条数据库迁移里有 32 条依赖链断在 `ee/` 企业版代码上
- 188 个文件引用同一个 EE 审计类型目录
- Infisical 的核心抽象是"应用配置 / Secret 同步"，而 Keynest 要解决的是"人的账号、密码、API Key、2FA 恢复码的保险箱"——两者数据模型只重合了一小部分

因此 Keynest 选择从零实现，只保留一个目标：**账号与密钥管理**。核心很小，每一行都能解释；所有代码独立编写，不包含 Infisical 的代码，许可证为 AGPL-3.0-only。

## 2. 技术架构

```
┌────────────────────────────────────────────────────────────┐
│ 浏览器（Next.js App Router · React 19 · 手写 CSS 毛玻璃）        │
└──────────────────────────┬─────────────────────────────────┘
                           │ HTTPS / Cookie(kn_session, kn_project)
┌──────────────────────────▼─────────────────────────────────┐
│ src/proxy.ts — 会话守卫（校验签名 JWT，未登录重定向 /login）        │
├────────────────────────────────────────────────────────────┤
│ app/api/**/route.ts — 41 个 Route Handler                   │
│   ├─ auth：登录 / TOTP / 登出（限流、challenge、session）       │
│   ├─ accounts：CRUD / reveal / versions / import           │
│   ├─ projects：多空间 CRUD 与切换                              │
│   ├─ residential / services / config / sidebar              │
│   ├─ security：overview / recovery-alert                    │
│   ├─ audit / servers / backup                               │
│   └─ account/security：TOTP 启停、恢复码重新生成                 │
├────────────────────────────────────────────────────────────┤
│ lib/ — 业务与安全原语                                          │
│   crypto.ts · session.ts · auth.ts · totp.ts · recovery.ts  │
│   backup.ts · backup-export.ts · account-import.ts          │
│   transfer.ts · transfer-1pux.ts · zip.ts · projects.ts     │
│   rate-limit.ts · config.ts · audit.ts · sidebar.ts         │
├────────────────────────────────────────────────────────────┤
│ db — Drizzle ORM → PostgreSQL 17（pg_trgm / GIN）             │
└────────────────────────────────────────────────────────────┘
              ▲
              │ tsx 脚本：seed · rotate-master-key · auto-backup
```

## 3. 数据模型

```
users ──< projects ──< accounts ──< account_fields
  │                       │
  │                       ├──< account_versions   (加密快照，版本回溯)
  │                       └──< audit_events        (谁看了哪个字段)
  ├──< projects ──< residential_proxies   (静态住宅线路，账密加密)
  │            └──< app_config            (工作台配置，键 → jsonb)
  └──< rate_limits                         (限流计数器)
```

完整表结构定义在 [`src/db/schema.ts`](../src/db/schema.ts)，迁移文件在 `drizzle/`。

### 3.1 核心表

| 表 | 作用 | 关键设计 |
| --- | --- | --- |
| `users` | 用户 / 登录凭据 | 口令 argon2id 哈希；TOTP 密钥与恢复码列表均为 AES-GCM 密文 |
| `projects` | 空间 | 每个空间独立的账号、字段、版本、线路、配置与备份；含 `description`、`updated_at` |
| `accounts` | 账号元数据 | 只有标题、分类、标签、状态、收藏、备注、网址、账号名；**行上没有任何密文**；软删除 `deleted_at` |
| `account_fields` | 字段密文 | `(account_id, key)` 唯一；`value_cipher` 为二进制密文；带 `secret` 标记区分敏感字段 |
| `account_versions` | 版本快照 | `(account_id, version)` 唯一；每次更新写一整份加密快照；`snapshot_cipher` |
| `audit_events` | 审计日志 | 记录 actor、动作、目标、metadata、时间；按空间 / 用户查询 |
| `residential_proxies` | 静态住宅线路 | 只存线路元数据；`password_cipher` 用伪 ID `proxy:<id>` 派生密钥，与账号密钥隔离 |
| `app_config` | 工作台配置 | `(project_id, key)` → jsonb，读取时逐项校验并兜底默认值 |
| `rate_limits` | 限流计数 | `key` 主键、`count`、`window_started_at`、`updated_at`，配窗口起点索引 |

### 3.2 索引

- `accounts.title / username / url / notes`：各自建 `pg_trgm` GIN 索引（`gin_trgm_ops`），加速多词 ILIKE
- `accounts.tags`：GIN 索引
- `rate_limits.window_started_at`：普通索引，用于过期行清理

> 注意：`array_to_string(tags, ' ')` 是 STABLE 函数，不能用于表达式索引，因此标签搜索不建 trgm 表达式索引，改由 `tags` GIN 索引与行内过滤配合。

### 3.3 配置项（`app_config`）

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `workspaceName` | `Keynest` | 工作台显示名称 |
| `defaultCategory` | `ai` | 新建账号默认分类 |
| `defaultSort` | `recent` | 列表默认排序（`recent` / `name` / `fields`） |
| `sessionHours` | `168` | 会话有效期（1–168 小时，仅影响之后新签发的 Cookie） |
| `defaultProxyProtocol` | `socks5` | 新建住宅线路默认协议 |
| `residentialService` | `true` | 静态住宅服务总开关 |

## 4. 加密设计

### 4.1 字段级加密格式

```
[1B 版本][12B IV][16B GCM tag][密文]
```

- **主密钥**：`MASTER_KEY`（32 字节 base64），只存在环境变量中
- **密钥派生**：`HKDF-SHA256(ikm = 主密钥, info = "account:<accountId>")` → 每个账号一把独立 256-bit 密钥
- **AAD**：`accountId:fieldKey:v1`，把 B 账号的密文挪到 A 账号下会解密失败
- **版本字节**：首字节是版本位，换算法或轮换主密钥时按版本分支
- **特殊伪 ID**：
  - `user:<userId>` + 字段 `totp` → TOTP 密钥
  - `user:<userId>` + 字段 `recovery` → 恢复码哈希列表
  - `proxy:<id>` + 字段 `password` → 静态住宅线路密码

`src/lib/crypto.ts` 不依赖任何业务模块；主密钥轮换所需的 `encryptValueWithKey / decryptValueWithKey / parseMasterKey` 也在这里。

### 4.2 明文出口

`POST /api/accounts/:id/reveal` 是账号字段明文的唯一出口，固定顺序：

1. 鉴权（会话 Cookie）
2. 校验归属（`id` + 当前空间 + 所有者）
3. 解密单个字段
4. 写审计 `account.reveal`
5. 返回明文

第 4 步失败则不返回明文（fail closed）。列表页与详情元数据接口永远不读取密文字段。

### 4.3 加密备份（`.knbackup`）

- 口令 → `scrypt(N=32768, r=8, p=1, 128-bit salt)` → 256-bit 密钥
- `AES-256-GCM`（随机 12B IV，AAD `keynest-backup:v1`）
- 文件本身是 JSON，`data` 里只有密文与元数据，口令不落盘
- 备份与恢复实现见 `src/lib/backup.ts`；网页端导出与自动备份脚本共用 `src/lib/backup-export.ts` 的 `buildBackupPayload(projectId)`

### 4.4 主密钥轮换

`npm run key:rotate`（支持 `-- --dry-run`）：

- 覆盖 5 类密文：`account_fields.value_cipher`、`account_versions.snapshot_cipher`、`residential_proxies.password_cipher`、`users.totp_secret_cipher`、`users.totp_recovery_codes_cipher`
- 先在内存里用旧密钥解开**所有**密文、用新密钥重加密；任何一条解不开立即中止且不写库
- 全部更新 + `system.key_rotate` 审计在同一个事务里，中途失败整体回滚
- 要求当前 `MASTER_KEY == MASTER_KEY_OLD` 且新旧不同，防止轮换错钥匙
- 提交后回读抽检一条新密文能否用新密钥解开

## 5. 请求生命周期

### 5.1 页面访问

`src/proxy.ts`（Next.js 16 proxy / middleware）匹配所有受保护路由（`/accounts`、`/residential`、`/services`、`/security`、`/servers`、`/logs`、`/config`、`/settings`、`/spaces`）：

1. 读取 `kn_session` Cookie 并用 `jose` 验签
2. 无效则重定向到 `/login`
3. 有效则放行；页面服务端组件通过 `loadShellContext()` 组装侧栏数据（空间列表、计数、配置、恢复码提醒）

### 5.2 内存 / 进程边界

- 无状态 API：所有状态都在 PostgreSQL，进程重启不丢计数、不丢会话
- 唯一的进程内状态：TOTP 启用流程的候选 secret（5 分钟过期）
- 限流计数落表，多个 Node 进程共享

### 5.3 多空间（Projects）

- 当前空间记在 HttpOnly Cookie `kn_project`（SameSite=Lax，1 年；`COOKIE_SECURE=1` 时加 Secure）
- Cookie 缺失、无效或指向不属于当前用户的空间时，自动回退到最早创建的"默认空间"；一个空间都没有时自动创建
- 所有查询都带 `project_id` 过滤，跨空间访问返回 404
- 删除规则：至少保留一个空间；空间里还有账号或线路时删除返回 409 并告知数量
- 审计动作：`project.create / project.update / project.delete / project.switch`

### 5.4 多词搜索

`GET /api/accounts?q=...`：

- 按空白拆成最多 8 个关键词
- 关键词之间 AND；单个关键词对 `title / username / url / notes / array_to_string(tags,' ')` 做 OR ILIKE
- `%`、`_`、`\` 转义
- 配合 `pg_trgm` GIN 索引与 `tags` GIN 索引

### 5.5 限流

`src/lib/rate-limit.ts` 的 `hitRateLimit(key, limit, windowMs)` 用单条 `INSERT ... ON CONFLICT DO UPDATE` 原子累加，窗口过期自动重置：

| 场景 | key | 限额 |
| --- | --- | --- |
| 登录密码尝试 | `login:<归一化邮箱>` | 5 次 / 60 秒 |
| 二步验证码 / 恢复码 | `totp:<userId>` | 5 次 / 5 分钟，成功即清零 |

每次写入有约 2% 概率顺带清理 1 天前的旧行。

## 6. 认证与两步验证

### 6.1 登录流程

1. `POST /api/auth/login` 校验邮箱与 argon2id 口令哈希
2. 未启用 TOTP → 直接签发会话 Cookie
3. 已启用 TOTP → 返回 5 分钟短命 challenge（scope=`totp`），**不下发 session cookie**
4. `POST /api/auth/totp` 用 challenge + 6 位动态码（或恢复码）换正式 session

半登录状态下没有 session cookie，proxy 会继续拦截受保护页面，避免二步被跳过。

### 6.2 TOTP

- 自实现 RFC 6238：SHA1 / 6 位 / 30 秒窗口 ±1
- 启用：`/settings` 生成候选 secret（进程内存保存 5 分钟）→ 输入 App 中的码 → 验过才落库，同时展示 10 个恢复码
- 关闭：必须同时提供当前密码 + 当前验证码

### 6.3 一次性恢复码

- 10 个 `XXXX-XXXX` 恢复码，去除 0/O/1/I 的 32 字符字母表；明文只在生成时展示一次
- 每个码单独 argon2id 哈希，10 个哈希 JSON 再整体 AES-GCM 加密落 `users.totp_recovery_codes_cipher`
- 使用后立即从列表移除；校验时不提前退出，10 个哈希全跑一遍防计时侧信道
- 恢复码使用会累加 `recovery_used_count` 并记录 `recovery_last_used_at`，触发全局提醒条
- 重新生成需当前密码 + 当前验证码；关闭 TOTP 会一并清掉恢复码

## 7. 版本回溯

- 每次改动（PATCH / 恢复 / 导入）写一整份加密快照到 `account_versions`
- 快照缺键 ≠ 当时被清空：恢复时用 `snapshot.username === undefined ? 当前值 : snapshot.username`，只有显式 `null` 才代表当时没有
- 恢复本身也生成新版本，回滚可以再回滚

## 8. 导入导出

### 8.1 导入

- 格式：Keynest CSV、Chrome / Edge、Bitwarden、LastPass、通用 CSV、1Password 1PUX、`.knbackup`
- 写入路径与手动新建一致：字段 `encryptValue` 落 `account_fields`，写 v1 快照到 `account_versions`，同一事务
- 去重键：`title + username`（大小写不敏感，库内 + 本批内，软删除不算）
- 审计：`account.import`

### 8.2 1Password 1PUX

`src/lib/zip.ts`（无依赖 ZIP 读取：EOCD → 中央目录 → 本地文件头，支持 stored / deflate，def 用 `DecompressionStream("deflate-raw")`）+ `src/lib/transfer-1pux.ts`：

- 只导入 `state === "active"`；归档条目、附件条目分别计数跳过
- 登录字段取 `loginFields` designation，再回退 `details.username / password`
- 分区字段按类型映射，key 规范化为合法字段名
- `otpauth://` 或纯 base32 统一存 `totpSecret`；SSH 私钥存为敏感字段 `secret`
- 所有文本按 `importItemSchema` 上限裁剪

### 8.3 导出与恢复

| 格式 | 内容 | 保护 |
| --- | --- | --- |
| `.knbackup` | 当前空间账号、字段明文、标签、备注 + 静态住宅线路 | 口令 → scrypt → AES-256-GCM |
| Keynest CSV | 完整字段列（`field:<key>`） | 需再次输入登录密码，带 UTF-8 BOM |
| Chrome / Edge CSV | `name,url,username,password,note` | 同上，不带 BOM |

恢复时服务端校验 `format/version/KDF 参数范围`，口令错或文件被改统一返回"口令不正确，或者备份文件已损坏"。审计：`backup.export` / `backup.restore`。

### 8.4 定时自动备份

`scripts/auto-backup.ts`（`npm run backup:auto`）：

- 口令：`--passphrase` 优先，其次环境变量 `BACKUP_PASSPHRASE`（≥8 位），不写入日志或审计
- `--dir` / `BACKUP_DIR`（默认 `backups`）、`--keep` / `BACKUP_KEEP`（默认 14）、`--project` / `BACKUP_PROJECT`、`--user` / `BACKUP_USER`
- 文件名 `keynest-backup-YYYYMMDD-HHmmss.knbackup`；按文件名时间戳只保留最新 N 份
- 每次执行写 `backup.auto` 审计（文件、空间、账号 / 字段 / 线路数、keep、pruned）

## 9. 静态住宅模块

- 线路账密保险箱：支持 socks5 / http / https，到期与状态自动推导
- 密码单独加密（`proxy:<id>`），明文显示走 reveal 且 fail-closed 写审计
- 连通性检测：`node:net` TCP 握手，4 秒超时
- 服务总开关 `app_config.residentialService`：关闭后新建 / 显示账密 / 启停 / 检测全部 403，页面只读
- 每条线路可单独快停，软删除

## 10. 前端架构

- `AppShell`（`src/components/app-shell.tsx`）：左侧毛玻璃侧栏 + 空间切换器 + 全局恢复码提醒条 + 右侧内容区
- 页面均为服务端组件（`src/app/*/page.tsx`），负责守卫与加载 `ShellContext`，交互交给客户端 view 组件
- `vault-app.tsx`：账号主界面（卡片 / 列表、搜索、筛选、抽屉、弹窗、导入导出、命令面板）
- 样式全部在 `src/app/globals.css`，使用 `--glass-*` 变量统一毛玻璃质感
- 品牌 Logo：`logos.ts` 匹配规则 + `logo-data.ts`（75 个内置矢量，来自 Simple Icons / SVGL）
- 交互快捷键：`⌘K` / `Ctrl+K` 命令面板、`/` 聚焦搜索、`N` 新建、`Esc` 关闭浮层

## 11. 目录速览

| 路径 | 说明 |
| --- | --- |
| `src/app/page.tsx` | 入口重定向 |
| `src/app/accounts/page.tsx` | 账号保险箱页面 |
| `src/app/spaces/page.tsx` | 空间管理 |
| `src/app/residential · services · security · servers · logs · config` | 六大控制台页面 |
| `src/app/settings/page.tsx` | 设置与安全（含 `#recovery`） |
| `src/app/login/page.tsx` | 两段式登录 |
| `src/app/api/**/route.ts` | 全部 API（见 [API.md](./API.md)） |
| `src/components/*` | `app-shell`、`vault-app`、`spaces-view`、各控制台 view、`transfer-dialog`、`command-palette`、`brand-logo` 等 |
| `src/lib/*` | 加密、备份、导入、限流、空间、TOTP、恢复码、配置、审计等核心库 |
| `scripts/*` | `seed.ts`、`rotate-master-key.ts`、`auto-backup.ts`、`fetch-logos.mjs` |
| `drizzle/*` | SQL 迁移与快照（含 `0003_spaces_search_rates.sql`） |
| `docs/*` | 架构、API、部署、开发文档与截图 |

## 12. 迁移记录

| 迁移 | 内容 |
| --- | --- |
| 初始迁移（0000–0002） | 用户、空间、账号、字段、版本、审计、住宅线路、配置、TOTP 与恢复码列 |
| `0003_spaces_search_rates.sql` | `projects.description / updated_at`；`users` 恢复码提醒三列；`rate_limits` 表；安装 `pg_trgm`；`accounts.title / username / url / notes` trgm GIN 索引与 `tags` GIN 索引 |

迁移为幂等 SQL，可用 `npm run db:push` 或手动按序执行。