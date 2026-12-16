# API 参考

Keynest 的所有接口都由 Next.js App Router 的 Route Handler 提供，位于 `src/app/api/**/route.ts`，共 41 个处理函数。

## 约定

- **认证**：除 `/api/auth/login`、`/api/auth/totp` 外均需登录会话 Cookie `kn_session`（HttpOnly，`jose` 签名 JWT）；未登录返回 `401`
- **空间**：多数资源按当前空间 Cookie `kn_project` 隔离；跨空间访问资源返回 `404`，不泄露资源是否存在
- **请求 / 响应**：JSON；错误统一返回 `{ "error": "中文提示" }`，常见状态码 `400 / 401 / 403 / 404 / 409 / 429 / 500`
- **限流**：登录相关 `429` 来自 `rate_limits` 表（登录 5 次/分钟，TOTP 5 次/5 分钟）
- **审计**：所有写操作与明文访问都会写入 `audit_events`；账号字段明文只通过 `POST /api/accounts/:id/reveal` 返回

## 认证

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/login` | 校验邮箱 + 口令；未启用 TOTP 直接签发会话；启用则返回 5 分钟 challenge（scope=`totp`），不下发会话 Cookie。限流 `login:<email>` |
| `POST` | `/api/auth/totp` | 用 challenge + 6 位动态码或恢复码换取正式会话。限流 `totp:<userId>`，成功清零 |
| `POST` | `/api/auth/logout` | 清除会话 Cookie，写登出审计 |

## 账号与密钥

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/accounts` | 账号列表 + 全量统计 `counts`；参数 `q`（多词搜索，空格分隔最多 8 词）、`category`、`tag`、`favorite=1`、`sort=recent\|name\|fields` |
| `POST` | `/api/accounts` | 新建账号：字段逐个加密落库并生成 v1 版本快照，同一事务 |
| `GET` | `/api/accounts/:id` | 账号详情元数据（字段名、是否敏感、标签、状态、版本号等；不含密文） |
| `PATCH` | `/api/accounts/:id` | 更新账号（字段、标签、状态等）并写入新版本；`{ favorite }` 走快捷分支，不更新时间 / 不写版本 |
| `DELETE` | `/api/accounts/:id` | 软删除账号（`deleted_at`） |
| `POST` | `/api/accounts/:id/reveal` | 解密单个字段并返回明文，先写审计（fail closed） |
| `GET` | `/api/accounts/:id/versions` | 版本列表（版本号、时间、变更摘要） |
| `GET` | `/api/accounts/:id/versions/:versionId` | 展开指定版本快照 |
| `POST` | `/api/accounts/:id/versions/:versionId` | 恢复到指定版本（恢复本身生成新版本） |
| `POST` | `/api/accounts/import` | 批量导入（1–500 条）；`source` 支持 `csv` / `1pux` 等；去重键 `title + username`，写 `account.import` 审计 |

## 多空间

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/projects` | 当前用户的全部空间及账号数 / 住宅线路数 |
| `POST` | `/api/projects` | 新建空间并自动设为当前（写 `kn_project` Cookie）；同名 `409` |
| `PATCH` | `/api/projects/:id` | 修改空间名称 / 描述；同名 `409` |
| `DELETE` | `/api/projects/:id` | 删除空空间；最后一个空间或非空空间返回 `409` |
| `POST` | `/api/projects/switch` | 切换当前空间，更新 `kn_project` Cookie，写 `project.switch` 审计 |

## 账号安全（TOTP / 恢复码）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/account/security` | 当前 TOTP 状态、恢复码剩余数量与使用记录、登录会话信息 |
| `POST` | `/api/account/security` | 生成候选 TOTP secret（仅存进程内存，5 分钟有效） |
| `PUT` | `/api/account/security` | 提交候选 secret + 动态码，确认启用 TOTP 并返回 10 个一次性恢复码（仅展示一次） |
| `DELETE` | `/api/account/security` | 关闭 TOTP：需当前密码 + 当前验证码；一并清除恢复码 |
| `POST` | `/api/account/security/recovery-codes` | 重新生成恢复码：需当前密码 + 当前验证码，旧码作废，恢复码提醒计数归零 |

## 安全状态

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/security/overview` | 安全概览：TOTP、恢复码使用情况、24h 风险事件、登录会话、加密参数、数据规模、最近认证事件 |
| `POST` | `/api/security/recovery-alert` | 关闭恢复码使用提醒条（记录 `recovery_alert_dismissed_at`，写审计） |

## 静态住宅与服务开关

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/residential` | 当前空间的住宅线路列表（服务关闭时仍可读元数据，明文类操作被拒） |
| `POST` | `/api/residential` | 新建线路（密码加密落库）；服务总开关关闭时 `403` |
| `PATCH` | `/api/residential/:id` | 修改标签 / 地址 / 端口 / 到期 / 协议等；未传密码时保留原密码 |
| `DELETE` | `/api/residential/:id` | 软删除线路 |
| `POST` | `/api/residential/:id/reveal` | 显示线路密码明文并写审计；服务关闭时 `403` |
| `POST` | `/api/residential/:id/toggle` | 启用 / 停用单条线路；总开关关闭时 `403` |
| `POST` | `/api/residential/:id/check` | `node:net` TCP 握手探测（4 秒超时） |
| `GET` | `/api/services` | 读取服务开关状态（当前含 `residentialService`） |
| `PATCH` | `/api/services` | 更新服务开关并写审计 |

## 配置、审计与概览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/config` | 读取当前空间配置（默认值兜底） |
| `PATCH` | `/api/config` | 更新变更的配置键（只对变更项写 `config.update` 审计） |
| `GET` | `/api/audit` | 审计查询：分组、关键词搜索、分页与统计（总数 / 24h / 明文访问） |
| `GET` | `/api/sidebar` | 侧栏计数（账号、收藏、线路、分类、标签） |
| `GET` | `/api/servers/overview` | 服务器概览：Node 运行时、PostgreSQL 版本 / 库大小 / 连接池 / 表行数、服务器类账号 |

## 备份与恢复

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/backup/export` | 导出当前空间：`knbackup` 加密备份（需备份口令）或明文 CSV（需当前登录密码）；写 `backup.export` 审计 |
| `POST` | `/api/backup/restore` | 用备份口令解密 `.knbackup` 并恢复；账号 / 线路去重，不合法的条目跳过；写 `backup.restore` 审计 |

自动备份不走 HTTP，由 `scripts/auto-backup.ts`（`npm run backup:auto`）调用 `src/lib/backup-export.ts` 的 `buildBackupPayload(projectId)` 生成同格式的 `.knbackup`。

## 常见审计动作

| 分组 | 动作示例 |
| --- | --- |
| 登录认证 | `auth.login`、`auth.login_failed`、`auth.totp_failed`、`auth.totp_recovery_used`、`auth.logout` |
| 账号 | `account.create`、`account.update`、`account.delete`、`account.reveal`、`account.favorite`、`account.restore`、`account.import` |
| 安全设置 | `security.totp_enabled`、`security.totp_disabled`、`security.recovery_regenerated`、`security.recovery_alert_dismissed` |
| 空间 | `project.create`、`project.update`、`project.delete`、`project.switch` |
| 静态住宅 | `residential.create`、`residential.update`、`residential.delete`、`residential.reveal`、`residential.toggle`、`residential.check` |
| 备份 / 系统 | `backup.export`、`backup.restore`、`backup.auto`、`system.key_rotate` |
| 配置 / 服务 | `config.update`、`service.toggle` |

完整中文标签、分组与风险判定见 [`src/lib/audit-labels.ts`](../src/lib/audit-labels.ts)。

## 相关文档

- 数据模型与加密细节：[ARCHITECTURE.md](./ARCHITECTURE.md)
- 威胁模型与加固清单：[../SECURITY.md](../SECURITY.md)
- 本地开发与迁移：[DEVELOPMENT.md](./DEVELOPMENT.md)