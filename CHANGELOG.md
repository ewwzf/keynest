# 更新日志

本项目的所有重要变更都记录在此文件。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.1.0] - 2026-12-15

首个公开版本：个人账号与密钥保险箱，AGPL-3.0-only 开源。

### 新增 · 保险箱与加密

- 账号字段级 AES-256-GCM 加密：密文格式 `[1B 版本][12B IV][16B GCM tag][密文]`，密钥由 `MASTER_KEY` 经 HKDF-SHA256 按 `account:<accountId>` 派生，AAD 绑定 `accountId:fieldKey:v1`
- 列表与元数据行不存密文；账号字段明文只通过 `POST /api/accounts/:id/reveal` 返回，先写审计再返回（fail closed）
- 口令使用 argon2id 哈希；会话使用 `jose` 签名的 HttpOnly Cookie
- `npm run key:rotate` 主密钥轮换脚本：覆盖账号字段、版本快照、住宅线路密码、TOTP 密钥、恢复码列表 5 类密文；支持 `--dry-run`，单事务更新并写 `system.key_rotate` 审计

### 新增 · 账号管理

- 8 个账号分类（AI / 邮箱 / 云服务 / 开发者 / 社交 / 支付 / 服务器 / 其他）与自定义标签、收藏、状态、备注、网址
- 字段模板按分类预置，同时支持自定义字段、敏感字段掩码
- 多词 AND 搜索（最多 8 个关键词，`pg_trgm` GIN 索引 + `tags` GIN 索引），支持分类、标签、收藏筛选与多种排序
- 品牌 Logo 自动识别：75 个内置矢量 Logo（Simple Icons / SVGL），按域名、关键词、别名规则匹配
- 卡片 / 列表双视图（`localStorage` 记忆）；详情抽屉、编辑弹窗
- 命令面板（`⌘K` / `Ctrl+K`）、`/` 聚焦搜索、`N` 新建、`Esc` 关闭
- 版本历史与一键恢复：每次改动生成加密快照，"缺键 ≠ 清空"，恢复本身也生成新版本

### 新增 · 多空间

- 空间（Project）管理页面 `/spaces`：新建、重命名 / 描述、切换、删除空空间
- 当前空间保存在 `kn_project` Cookie（`COOKIE_SECURE=1` 时加 Secure），无效空间自动回退默认空间
- 账号、版本、配置、静态住宅、备份全部按空间隔离；跨空间访问返回 404
- 至少保留一个空间；非空空间禁止删除（409）

### 新增 · 认证与两步验证（TOTP）

- 两段式登录：启用 TOTP 后，密码正确仅返回 5 分钟 challenge，不下发会话 Cookie；动态码通过后才签发会话
- 自实现 RFC 6238 TOTP（SHA1 / 6 位 / 30 秒，窗口 ±1）；启用需验证动态码，关闭需密码 + 验证码
- 10 个一次性恢复码（`XXXX-XXXX`）：单独 argon2id 哈希后整体加密落库，明文只展示一次，校验全量哈希防计时侧信道
- 恢复码使用提醒条与 `/settings#recovery` 使用记录；剩余 ≤ 2 个时提醒重新生成；重新生成需密码 + 验证码
- 落库限流：登录 5 次/分钟、TOTP / 恢复码 5 次/5 分钟（成功清零），被限流返回 429 并写审计

### 新增 · 静态住宅与服务开关

- 静态住宅线路管理 `/residential`：socks5 / http / https，到期与状态自动推导，账密单独加密
- 密码显示走 reveal 并在服务关闭时拒绝；TCP 连通性检测（`node:net`，4 秒超时）
- 服务总开关 `/services`：关闭后住宅新建、显示密码、启停、检测均返回 403，页面只读
- 工作台配置 `/config`：工作台名称、默认分类、默认排序、会话有效期（1–168 小时）、默认代理协议、静态住宅开关

### 新增 · 控制台

- 安全状态 `/security`：TOTP、恢复码使用、24 小时风险事件、会话、加密参数、数据规模、最近认证事件
- 服务器概览 `/servers`：Node 运行时、PostgreSQL 版本 / 库大小 / 连接池 / 表行数、服务器类账号
- 操作日志 `/logs`：审计分组、中文标签、关键词搜索、分页与统计

### 新增 · 导入、导出与备份

- 导入：Keynest CSV、Chrome / Edge、Bitwarden、LastPass、通用 CSV（RFC 4180，支持 BOM 与多行字段）、1Password 1PUX、`.knbackup`；单次 1–500 条，预览、自动分类、去重（`title + username`）
- 1PUX 解析：仓库内无依赖 ZIP 读取（stored / deflate），只导入 active 条目，支持 `otpauth://` / 纯 base32 TOTP 与 SSH 密钥
- 导出：`.knbackup` 加密备份（scrypt N=32768, r=8, p=1 → AES-256-GCM，AAD `keynest-backup:v1`）；Keynest CSV 与 Chrome / Edge 明文 CSV（需再次输入登录密码）
- 恢复：校验格式与 KDF 参数，口令错统一提示；账号与线路逐条校验、去重后事务写入
- 自动备份脚本 `npm run backup:auto`：输出 `.knbackup`，按 `--keep` 轮转旧文件，写 `backup.auto` 审计；支持参数与环境变量（`BACKUP_PASSPHRASE / BACKUP_DIR / BACKUP_KEEP / BACKUP_PROJECT / BACKUP_USER`）

### 新增 · 界面

- 毛玻璃 + 星空蓝白风格；全站响应式
- 设置页 `/settings`：TOTP 两步验证启停、一次性恢复码生成与使用记录
- 登录页与侧栏加入「源码 · AGPL-3.0」链接

### 工程化

- Next.js 16（App Router）+ React 19 + TypeScript strict；PostgreSQL 17 + Drizzle ORM；`pg_trgm`
- SQL 迁移 `0000`–`0003`，其中 `0003_spaces_search_rates.sql` 为幂等迁移
- GitHub Actions CI（Node 22 + `postgres:17`，`npm ci` → `typecheck` → `build`）、Issue / PR 模板、Dependabot、`.editorconfig`
- 文档：`README.md`、`README.en.md`、`docs/ARCHITECTURE.md`、`docs/API.md`、`docs/DEPLOYMENT.md`、`docs/DEVELOPMENT.md`、`SECURITY.md`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`
- 界面截图 7 张（`docs/screenshots/`）

### 已验证

- 多空间 API 与浏览器端切换、删除拦截规则
- 多词搜索与 `% _ \` 转义
- 登录 / TOTP 限流返回 429 与成功清零
- 恢复码提醒的 SSR、落库与关闭流程
- 1PUX 浏览器上传、预览、导入与 reveal 校验
- 自动备份连续 3 次 `--keep 2` 轮转、解密校验与审计
- 主密钥轮换前后密文抽取验证
- 导入 / 导出 / 恢复闭环与各页面浏览器验收
- `npm run typecheck` 与 `npm run build`

### 已知限制

- 静态住宅暂为账号保险箱 + TCP 探测，未内置代理转发进程
- 外部系统同步（如与外部仓库 / 通知渠道联动）尚未实现，路线图见 README
- 单用户实例优先，团队与文件夹级 RBAC 尚在规划中

[0.1.0]: https://github.com/ewwzf/keynest/releases/tag/v0.1.0