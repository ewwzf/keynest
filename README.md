<div align="center">

<img src="./docs/screenshots/01-accounts.png" alt="Keynest — 全部账号界面" width="880" />

<br />

# Keynest

**个人自用的账号与密钥保险箱** —— 把 AI 账号、邮箱、云服务、API Key、Token 和静态住宅线路，收进一个字段级加密的私人金库。

[![License](https://img.shields.io/badge/License-AGPL--3.0--only-3B82F6?style=flat-square)](./LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-22C55E?style=flat-square)](./CONTRIBUTING.md)
[![Docs](https://img.shields.io/badge/Docs-中文文档-0EA5E9?style=flat-square)](./docs/ARCHITECTURE.md)

[功能特性](#功能特性) · [界面预览](#界面预览) · [架构总览](#架构总览) · [快速开始](#快速开始) · [文档地图](#文档地图) · [路线图](#路线图)

<sub>源码：<a href="https://github.com/ewwzf/keynest">github.com/ewwzf/keynest</a> · 许可证：<a href="./LICENSE">AGPL-3.0-only</a> · English overview: <a href="./README.en.md">README.en.md</a></sub>

</div>

---

## 为什么是 Keynest

AI 时代，一个人手里往往同时握着几十个账号：OpenAI / Claude / Gemini 这些 AI 服务，Gmail / Outlook 这些邮箱，再加上 GitHub、Stripe、阿里云、VPS……密码、API Key、Token、Cookie、2FA 恢复码散落在浏览器、笔记和聊天记录里。

Keynest 用**一个自己部署的保险箱**接管这些资产：

- **值在写入前就加密**：每个字段独立 AES-256-GCM 加密，密钥由主密钥经 HKDF 按账号派生，库里只有密文
- **明文只有一个出口**：只有 `reveal` 才会解密，且先写审计再返回明文；审计写不进去就不返回（fail closed）
- **完整的管理体验**：8 大分类 + 字段模板 + 标签 + 收藏 + 卡片/列表视图 + 多关键词搜索 + 版本回溯 + 全局命令面板
- **认真对待安全**：TOTP 两步验证、一次性恢复码与使用提醒、落库的登录限流、会话时长可配、主密钥在线轮换
- **数据握在自己手里**：多空间隔离、加密备份 `.knbackup`、明文 CSV 导出需二次验证密码、定时自动备份与保留份数轮转

## 功能特性

### 🔐 保险箱与加密

- 字段级 AES-256-GCM，密文格式 `[1B 版本][12B IV][16B GCM tag][密文]`；HKDF 按 `account:<id>` 派生密钥，AAD 绑定 `accountId:fieldKey:v1`，密文跨账号搬移无法解密
- `POST /api/accounts/:id/reveal` 是唯一明文出口：鉴权 → 校验归属 → 解密 → 写审计，审计失败即中止
- 列表接口不读密文，只返回标题、分类、标签、字段名等元数据；敏感字段在界面默认掩码，点「显示」才解密
- 软删除（`deleted_at`），误删可捞回，审计仍可追溯
- 主密钥在线轮换脚本 `npm run key:rotate`：单事务重加密 5 类密文，支持 `--dry-run` 演练

### 🗂 账号管理

- 8 个分类：AI 账号、邮箱、云服务、开发者、社交、支付、服务器、其他，各自带字段模板
- 字段模板：不同账号类型（如 OpenAI、Gmail、Stripe、阿里云、VPS）自动补齐合适的字段
- 标签、收藏、状态（正常 / 即将到期 / 已过期 / 已停用）、备注
- 卡片 / 列表双视图、排序（最近更新 / 名称 A–Z / 字段最多），偏好记忆在 `localStorage`
- 多关键词搜索：空格分隔最多 8 个词（词间 AND，跨标题 / 账号 / 网址 / 备注 / 标签 OR），`pg_trgm` GIN 索引加速，`% _ \` 自动转义
- 内置密码生成器：Web Crypto 拒绝采样 + Fisher–Yates 洗牌，长度 12–64、字符集可配、实时强度与熵值

### 🛡 安全与访问控制

- TOTP 两步验证（自实现 RFC 6238，无第三方依赖），密码通过后只发 5 分钟短命 challenge，验过动态码才换正式会话
- 10 个一次性恢复码：每个码单独 argon2id 哈希，整体再用 AES-GCM 加密落库；明文只在生成时展示一次
- 恢复码使用提醒：用掉恢复码或剩余 ≤2 个时全局提醒条，可直达 `/settings#recovery` 重新生成
- 登录限流（5 次 / 分钟）与 TOTP 限流（5 次 / 5 分钟）落 `rate_limits` 表，重启不丢、多进程共享
- 会话与配置：`jose` 自签 JWT，有效期 1–168 小时可配；`COOKIE_SECURE=1` 支持 HTTPS 部署
- 全量审计日志 `/logs`：分组筛选、关键词搜索、总数 / 24h / 明文访问三项统计，每个写操作都有中文标签

### 📦 多空间 · 版本 · 备份

- **多空间（Workspace）**：按用途拆分账号（工作 / 个人 / 测试），空间之间数据完全隔离；侧栏切换器 + `/spaces` 管理页
- **版本回溯**：每次改动写一整份加密快照 `account_versions`，可展开对比并一键恢复；恢复本身也生成新版本
- **导入**：CSV（Keynest / Chrome / Edge / Bitwarden / LastPass / 通用）、**1Password 1PUX**（自带无依赖 ZIP 读取器）、`.knbackup` 加密备份
- **导出**：`.knbackup` 加密备份（scrypt + AES-256-GCM）、Keynest 明文 CSV、Chrome / Edge 明文 CSV（需二次验证登录密码）
- **定时自动备份**：`npm run backup:auto`，按保留份数轮转旧备份，写 `backup.auto` 审计

### 🧭 控制台与界面

| 模块 | 路径 | 能力 |
| --- | --- | --- |
| 账号保险箱 | `/accounts` | 卡片 / 列表、搜索、分类与标签筛选、详情抽屉、版本历史 |
| 空间管理 | `/spaces` | 空间卡片、新建 / 编辑 / 删除、切换与隔离说明 |
| 静态住宅 | `/residential` | 线路账密保险箱（socks5 / http / https）、到期状态、TCP 连通性探测 |
| 服务开关 | `/services` | 静态住宅服务总开关与单线路快停，关闭期间相关操作全部 403 |
| 安全状态 | `/security` | TOTP、恢复码余量、24h 风险事件、登录会话、加密参数、数据规模 |
| 服务器概览 | `/servers` | Node 运行时、PostgreSQL 连接池与库表行数、服务器类账号 |
| 操作日志 | `/logs` | 全量审计事件流、分组筛选、关键词搜索 |
| 配置管理 | `/config` | 工作台名称、默认分类与排序、会话时长、住宅默认协议 |
| 设置与安全 | `/settings` | TOTP 两步验证启停、一次性恢复码生成与使用记录 |

- 全局命令面板 `⌘K` / `Ctrl+K`：搜账号、执行操作、跳转页面
- 毛玻璃 + 星空极光氛围的蓝白界面，纯手写 CSS（无 Tailwind）
- 75 个内置真实品牌 Logo（Simple Icons / SVGL），按域名 → 标题 → 邮箱域名自动匹配
- 中文界面与中文文案；窄屏下自动折叠侧栏与次要列

## 界面预览

| 账号详情 · 版本历史入口 | 导入 / 导出与定时自动备份 |
| :---: | :---: |
| ![账号详情](docs/screenshots/02-account-detail.png) | ![导入导出](docs/screenshots/06-transfer.png) |
| **空间管理** | **安全状态** |
| ![空间管理](docs/screenshots/03-spaces.png) | ![安全状态](docs/screenshots/04-security.png) |
| **静态住宅** | **全局命令面板 ⌘K** |
| ![静态住宅](docs/screenshots/05-residential.png) | ![命令面板](docs/screenshots/07-command-palette.png) |

## 架构总览

```mermaid
flowchart LR
  subgraph Client["浏览器"]
    UI["Next.js App Router UI<br/>手写 CSS · 毛玻璃 · 星空"]
  end

  subgraph Server["Next.js 16 全栈服务"]
    Proxy["src/proxy.ts<br/>会话守卫"]
    API["Route Handlers /api/*"]
    Auth["auth.ts · session.ts<br/>jose JWT · argon2id · TOTP"]
    Crypto["crypto.ts<br/>AES-256-GCM + HKDF"]
    Audit["audit.ts<br/>fail-closed 审计"]
    Backup["backup.ts · backup-export.ts<br/>scrypt + AES-256-GCM"]
  end

  subgraph Data["数据层"]
    Drizzle["Drizzle ORM"]
    PG[("PostgreSQL 17<br/>pg_trgm · GIN")]
    Files["backups/*.knbackup"]
  end

  Scripts["scripts/*<br/>seed · key:rotate · auto-backup"]

  UI --> Proxy --> API
  API --> Auth
  API --> Crypto --> Drizzle
  API --> Audit --> Drizzle
  API --> Backup --> Drizzle
  Drizzle --> PG
  Backup --> Files
  Scripts --> Drizzle
  Scripts --> Backup
```

**一次明文读取的路径**

1. `proxy.ts` 校验签名会话 Cookie，未登录访问受保护页面重定向到 `/login`
2. 路由处理函数按 `id` + 当前空间 + 所有者校验归属，跨空间或不存在统一 404
3. `crypto.ts` 用主密钥 → HKDF 派生账号密钥 → AES-256-GCM 解密并校验 AAD
4. 先写入 `audit_events`，写失败则整个请求中止（fail closed）
5. 返回明文给前端；列表与详情元数据永远不读取密文字段

**项目结构**

```
keynest/
├── src/
│   ├── app/            # 页面（App Router）与 /api 路由
│   ├── components/     # AppShell、保险箱、抽屉、弹窗、命令面板、Logo
│   ├── lib/            # 加密、备份、导入、限流、项目、TOTP、审计、配置
│   ├── db/schema.ts    # Drizzle 表结构与索引
│   └── proxy.ts        # 登录会话守卫
├── scripts/            # seed · rotate-master-key · auto-backup · fetch-logos
├── drizzle/            # SQL 迁移与快照
├── docs/               # 架构、API、部署、开发文档与界面截图
└── .github/            # CI、Issue 模板、PR 模板、Dependabot
```

更多设计细节见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

## 技术栈

| 层 | 选择 | 说明 |
| --- | --- | --- |
| 框架 | Next.js 16（App Router） | 前后端同仓库，页面与 API 路由一体 |
| 语言 | TypeScript 5（strict） | `npm run typecheck` 零错误 |
| 数据库 | PostgreSQL 17 + Drizzle ORM | 迁移为纯 SQL 文件，`pg_trgm` / GIN 索引 |
| 加密 | Node `crypto`（AES-256-GCM + HKDF + scrypt） | 不引第三方加密库，减少供应链面 |
| 认证 | `jose` 自签 JWT + `argon2id` 口令哈希 + 自实现 TOTP | 单人保险箱，不需要 OAuth / SSO |
| 样式 | 手写 CSS（约 5100 行） | 不引 Tailwind，细粒度控制毛玻璃质感 |
| CI | GitHub Actions（Node 22 + PostgreSQL 17） | typecheck + build |

## 快速开始

**环境要求**：Node.js ≥ 22（已验证 26.12）、PostgreSQL ≥ 14（已验证 17）、npm ≥ 10。

```bash
git clone https://github.com/ewwzf/keynest.git
cd keynest

npm install
cp .env.example .env.local          # 填写 DATABASE_URL / MASTER_KEY / SESSION_SECRET

# 生成密钥
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET

npm run db:push                     # 同步表结构与索引（或按顺序执行 drizzle/*.sql）
npm run db:seed                     # 可选：写入 8 条演示账号
npm run dev                         # http://localhost:3000
```

演示账号：`you@local / keynest123`（由 `npm run db:seed` 创建，请务必修改或重新初始化）。
生产构建：`npm run build && npm start`，详细步骤与反向代理配置见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)。

**环境变量**

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | PostgreSQL 连接串 |
| `MASTER_KEY` | ✅ | 32 字节 base64 主密钥；丢失后所有密文不可解 |
| `SESSION_SECRET` | ✅ | 48 字节 base64 会话签名密钥 |
| `COOKIE_SECURE` | — | 设为 `1` 时会话 Cookie 带 `Secure`（HTTPS 部署时开启） |
| `SEED_EMAIL` / `SEED_PASSWORD` | — | `npm run db:seed` 使用的演示账号 |

**常用脚本**

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（端口 3000） |
| `npm run build` / `npm start` | 生产构建 / 启动 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run db:push` | 将 Drizzle schema 同步到数据库 |
| `npm run db:seed` | 写入演示数据 |
| `npm run key:rotate` | 主密钥轮换（先加 `-- --dry-run` 演练） |
| `npm run backup:auto` | 定时自动备份（需 `BACKUP_PASSPHRASE`） |

## 文档地图

| 文档 | 内容 |
| --- | --- |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | 数据模型、加密与密钥派生、模块划分、请求生命周期、空间隔离、备份与主密钥轮换 |
| [docs/API.md](./docs/API.md) | 全部 41 个 Route Handler 的方法、鉴权与用途 |
| [SECURITY.md](./SECURITY.md) | 安全模型、威胁边界、漏洞报告方式与自托管加固清单 |
| [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) | 生产构建、反向代理（Caddy / Nginx）、HTTPS、数据库备份、计划任务与升级 |
| [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md) | 本地开发、迁移流程、代码约定、验证清单 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 参与贡献的流程、提交规范与评审标准 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本变更记录 |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | 社区行为准则 |

## 路线图

**v0.1.0 — 已交付**

- [x] 字段级加密保险箱、reveal 单出口与 fail-closed 审计
- [x] 8 大分类、字段模板、标签、收藏、状态、卡片 / 列表视图
- [x] TOTP 两步验证、一次性恢复码与使用提醒
- [x] 版本回溯、加密备份导出 / 恢复、CSV 与 1Password 1PUX 导入
- [x] 多空间隔离与 `/spaces` 管理页
- [x] 多关键词搜索 + `pg_trgm` / GIN 索引、限流落库
- [x] 静态住宅、服务开关、安全状态、服务器概览、操作日志、配置管理六大控制台
- [x] 全局命令面板、真实品牌 Logo、毛玻璃视觉体系
- [x] 定时自动备份脚本与主密钥轮换脚本

**下一步**

- [ ] 外部系统同步：把指定账号字段下发到 CI / 服务器 `.env` 或 webhook
- [ ] 多实例缓存与限流：量大时把计数与账号缓存迁到 Redis
- [ ] 团队成员与文件夹级 RBAC（当前定位是单人保险箱）
- [ ] WebAuthn / Passkey 作为第二因素
- [ ] 官方 Docker Compose 一键部署模板

## 贡献

欢迎提交 Issue 与 Pull Request！开始之前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。安全相关问题请不要公开提 Issue，按 [SECURITY.md](./SECURITY.md) 的方式反馈。

## 许可证与致谢

- 本项目以 **GNU Affero General Public License v3.0（`AGPL-3.0-only`）** 开源，完整条款见 [LICENSE](./LICENSE)。
- 可自由使用、修改、分发；分发修改版，或修改后通过网络向用户提供服务时，须按 AGPL 第 13 条向这些用户提供对应源码。
- 本项目为独立实现，不包含 Infisical 的代码；设计取舍见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md#1-设计取舍为什么不直接-fork-infisical)。
- 界面中的品牌名称与 Logo 仅用于标识账号来源；矢量图标来自 [Simple Icons](https://simpleicons.org/)（CC0-1.0）与 [SVGL](https://svgl.app/)，商标归各品牌所有。