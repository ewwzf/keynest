# 开发指南

## 环境要求

- Node.js ≥ 22（开发机验证版本 26.12；CI 使用 Node 22）
- PostgreSQL ≥ 14（验证版本 17）
- npm ≥ 10

## 本地启动

```bash
npm install
cp .env.example .env.local
```

生成密钥并写入 `.env.local`：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
```

没有本地 PostgreSQL？可以用 Docker 起一个：

```bash
docker run --name keynest-pg -d \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=keynest \
  -p 5432:5432 postgres:17
```

初始化并启动：

```bash
npm run db:push      # 同步 schema 与索引（会启用 pg_trgm）
npm run db:seed      # 可选：8 条演示账号（you@local / keynest123）
npm run dev          # http://localhost:3000
```

> 修改代码后如需验证生产构建：`npm run build`，再重启 `npm start` 进程。类型检查：`npm run typecheck`。

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | PostgreSQL 连接串 |
| `MASTER_KEY` | ✅ | 32 字节 base64 主密钥 |
| `SESSION_SECRET` | ✅ | 48 字节 base64 会话签名密钥 |
| `COOKIE_SECURE` | — | `1` 时会话 Cookie 带 Secure（HTTPS） |
| `SEED_EMAIL` / `SEED_PASSWORD` | — | `db:seed` 使用的演示账号 |
| `BACKUP_PASSPHRASE` / `BACKUP_DIR` / `BACKUP_KEEP` / `BACKUP_PROJECT` / `BACKUP_USER` | — | 自动备份脚本参数（也可用命令行 flags） |

## 目录结构

```
src/
  app/                 # 页面（App Router）与 api/**/route.ts
  components/          # 客户端界面组件
  lib/                 # 业务与安全核心
  db/                  # Drizzle schema 与连接
  proxy.ts             # 会话守卫
scripts/               # seed / rotate-master-key / auto-backup / fetch-logos
drizzle/               # SQL 迁移与 meta 快照
docs/                  # 文档与截图
.github/               # CI、模板、Dependabot
```

模块职责详见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## 数据库迁移

- Schema 定义在 `src/db/schema.ts`
- 快速同步：`npm run db:push`
- 生成迁移：`npx drizzle-kit generate`，把生成的 SQL 放到 `drizzle/` 并保持幂等（`IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`）
- 最近一次迁移：`drizzle/0003_spaces_search_rates.sql`（恢复码提醒列、空间描述 / 更新时间、`rate_limits`、`pg_trgm` GIN 索引）
- 注意：`array_to_string(tags, ' ')` 是 STABLE 函数，不能建表达式索引；标签搜索靠 `tags` GIN 索引

## 代码约定

- **语言**：界面文案、注释、错误提示统一使用中文
- **TypeScript**：strict 模式；对外部输入使用 `zod` 校验；公共类型放在 `src/lib/types.ts`
- **安全默认值**：
  - 列表 / 元数据接口不读取密文字段；明文只能走 reveal 类接口
  - 所有写操作与明文访问都调用 `recordAudit`，审计失败必须中止（fail closed）
  - 所有资源查询带 `project_id`（以及所有者校验），跨空间统一返回 404
  - 删除优先软删除（`deleted_at`）
- **依赖策略**：加密、TOTP、ZIP 读取、CSV 解析等核心能力保持仓库内实现，不轻易新增运行时依赖；确需新增请在 PR 中说明理由与替代方案
- **样式**：全部写在 `src/app/globals.css`，复用 `--glass-*` 变量与现有组件类；不引入 Tailwind 或 CSS-in-JS
- **组件划分**：`page.tsx` 负责守卫与加载 `ShellContext`，交互逻辑放在 `components/*-view.tsx` 客户端组件
- **图标**：使用 `src/components/icons.tsx` 的内联 SVG（`<Icon name="..." />`）；品牌 Logo 走 `BrandLogo` / `logos.ts`

## 验证清单

提交 PR 前至少完成：

```bash
npm run typecheck
npm run build
```

并手动回归受影响的部分：

- 登录（口令 → TOTP / 恢复码）与登出
- `/accounts`：新建 / 编辑 / 删除、卡片与列表切换、多词搜索、标签与分类筛选、详情抽屉 reveal、版本历史恢复
- `/spaces`：新建空间、切换空间、重命名、删除空空间与拦截非空空间
- `/settings`：TOTP 启停、恢复码重新生成、恢复码提醒条
- 导入导出：CSV / 1PUX 预览与导入、`.knbackup` 导出与恢复
- 控制台：`/residential`、`/services`、`/security`、`/servers`、`/logs`、`/config`
- 权限边界：未登录访问受保护页面被重定向；跨空间资源返回 404；服务开关关闭时住宅相关写操作 403

涉及数据层或加密的改动，额外说明迁移方式和回滚方式。

## 调试技巧

- `npm run build` 后必须重启 `npm start` 进程，页面才会使用新构建
- 接口返回异常时先看服务端日志与 `/logs` 审计分组
- 数据库直查（只读）：`select title, category from accounts where deleted_at is null;`；**不要**在日志或 Issue 中粘贴任何密文、密钥或真实账号
- 需要重置演示数据时可重新执行 `npm run db:seed`（幂等）
- 自动备份：`BACKUP_PASSPHRASE=... npm run backup:auto -- --dir /tmp/kn-backups --keep 2`

## 发布新版本

1. 更新 `CHANGELOG.md` 与 `package.json` 版本号
2. 跑通 `npm run typecheck` 与 `npm run build`
3. 提交并打标签：`git tag -a vX.Y.Z -m "vX.Y.Z" && git push --tags`
4. 在 GitHub Releases 中基于 `CHANGELOG.md` 生成发布说明