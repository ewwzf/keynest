# Keynest

个人自用的账号与密钥保险箱。管 AI 账号、邮箱、云服务、支付、服务器和各类 token——**值在写入前就加密**，明文只有一条出口，且每次查阅都留审计。

## 为什么不用现成的

试过基于 Infisical 的 MIT 核心二次开发，结论是"拆楼成本"远大于自建：698 条迁移里有 32 条依赖链断在企业版代码上，188 个文件引用同一个 EE 审计类型目录。这个仓库只做一件事——账号管理——所以核心很小、每一行都能解释。

## 技术栈

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 框架 | Next.js 16（App Router，全栈） | 前后端同一个仓库，路由即 API |
| 数据库 | PostgreSQL 17 + Drizzle ORM | 类型安全，迁移是纯 SQL 文件 |
| 加密 | Node `crypto`（AES-256-GCM + HKDF） | 不引第三方加密库，减少供应链面 |
| 认证 | 自签 JWT（jose）+ argon2id 口令哈希 | 单人使用，不需要 OAuth/SSO 那套 |
| 样式 | 手写 CSS | 不引 Tailwind，少一层构建 |

## 安全模型

**字段级加密。** 每个字段独立加密，格式 `[1B 版本][12B IV][16B GCM tag][密文]`。密钥由主密钥经 HKDF 派生，`info = account:<accountId>`，所以：

- AAD 绑定 `accountId:fieldKey:v1`，把 B 账号的密文挪到 A 账号下会解密失败
- 单条密文泄露不影响其它账号
- 首字节是版本位，换算法或轮换主密钥时按版本分支，不用猜

**明文出口只有一个。** `POST /api/accounts/:id/reveal` 固定顺序：鉴权 → 校验归属 → 解密 → 写审计。审计写不进去就不返回明文（fail closed）。

**列表页永远不碰密文。** 列表只查元数据（标题、分类、标签、字段名），密文留在 `account_fields` 里，只有 reveal 才读。

**软删除。** `deleted_at` 而不是物理删除，误删能从库里捞回来，审计记录也仍然指得到。

## 数据模型

```
users ──< projects ──< accounts ──< account_fields
                          │
                          ├──< account_versions   (加密快照，版本回溯)
                          └──< audit_events       (谁看了哪个字段)

projects ──< residential_proxies   (静态住宅线路，账密加密)
projects ──< app_config            (工作台配置，键 → jsonb)
```

- `accounts` 行上**没有任何密文**，只有标题、分类、标签这类可搜索元数据
- `account_fields` 是密文的家，`(account_id, key)` 唯一
- `account_versions` 每次更新写一整份加密快照，`(account_id, version)` 唯一
- `residential_proxies` 只存线路元数据（标签/协议/地址/到期/状态），`password_cipher` 用伪 ID `proxy:<id>` + 字段名 `password` 派生密钥，与账号密钥互相隔离
- `app_config` 按 `(project_id, key)` 存 jsonb，读取时逐项校验并兜底到默认值

## 两步验证（TOTP）

自己实现了 RFC 6238（SHA1 / 6 位 / 30 秒窗口 ±1），不引第三方库——这段代码要经得起逐行读。TOTP 密钥复用字段级加密，用伪账号 `user:<userId>` + 字段名 `totp` 派生密钥，所以没有另开一套加密路径。

流程分两段，密码对了不算登录：

1. `POST /api/auth/login` 校验通过但用户启用了 TOTP → 只返回 5 分钟短命 challenge（scope=`totp`），**不下发 session cookie**
2. `POST /api/auth/totp` 用 challenge + 6 位码换正式 session

没下发 session 是故意的：proxy 认 cookie，半登录状态如果能读到 `/accounts`，二步就白做了。

- 启用：`/settings` → 生成候选 secret（只存进程内存，5 分钟不确认就作废）→ 输入 App 里的码 → 验过才落库，同时展示 10 个恢复码
- 关闭：必须同时给当前密码 + 当前验证码，防止 session 被劫持后直接摘掉二步

### 一次性恢复码

启用 TOTP 时同时发 10 个恢复码（`XXXX-XXXX`，去掉 0/O/1/I 的 32 字符字母表），**明文只在生成那一刻出现一次**。

- 存储：每个码单独 argon2id 哈希，10 个哈希的 JSON 再整体用 AES-GCM 加密落 `users.totp_recovery_codes_cipher`（AAD 绑定 `user:<id>:recovery`）
- 登录：验证码页点「无法使用认证器？用恢复码」→ 输入任意一个未用过的码（大小写、横线都容错）→ 成功后该码立即从列表里移除，审计写 `auth.totp_recovery_used`，`auth.login` 的 metadata 带 `recovery: true`
- 重新生成：`/settings` 里必须同时过当前密码 + 当前验证码，旧码全部作废、剩余数量回到 10
- 校验时不提前退出，10 个哈希全跑一遍，避免通过耗时判断匹配位置
- 关闭两步验证会一并清掉恢复码

## 版本回溯

每次改动（PATCH / 恢复）都往 `account_versions` 写一整份**加密快照**，`(account_id, version)` 唯一。抽屉里「版本历史」→ 展开任一版本 → 看当时字段 → 恢复。

两个语义细节：

- **快照里缺键 ≠ 当时被清空**。恢复时用 `snapshot.username === undefined ? 当前值 : snapshot.username`，只有显式 `null` 才代表"当时就是没有"。否则老版本会把后来补的 username / tags 抹掉。
- **恢复本身也生成新版本**，所以回滚可以再回滚，不是破坏性操作。

## 控制台模块

`/accounts`、`/settings` 和下面 6 个页面共用 `AppShell`（左侧毛玻璃侧栏 + 右侧内容区），侧栏计数由 `/api/sidebar` 在每次数据变更后刷新。

| 路径 | 做什么 | 关键点 |
| --- | --- | --- |
| `/residential` | 静态住宅线路账密保险箱 | 支持 socks5/http/https，到期/状态自动推导；密码单独加密，显示明文走 reveal 且 fail-closed 写审计；节点连通性用 `node:net` TCP 握手探测（4s 超时）；软删除 |
| `/services` | 服务开关 | 目前是「静态住宅服务」总开关（`app_config.residentialService`），关闭后新建/显示账密/启停/检测全部 403 并在 `/residential` 显示只读横幅；每条线路可单独快停 |
| `/security` | 安全状态 | 两步验证、恢复码余量、24h 风险事件、登录与会话、加密参数、数据规模、最近认证事件，全部现算不缓存 |
| `/servers` | 服务器概览 | Node 运行时（版本/PID/内存/运行时长）、PostgreSQL 版本/库大小/连接池/8 张表行数、以及分类为 server 的账号列表 |
| `/logs` | 操作日志 | 全量审计事件流：按分组（登录/账号/安全/住宅/系统）筛选、关键词搜索（LIKE 转义）、总数 / 24h / 明文访问三项统计 |
| `/config` | 配置管理 | 工作台名称、新建账号默认分类、列表默认排序、会话有效期（1–168h，只影响之后新签发的 Cookie）、住宅默认协议；保存后 `router.refresh()` 立即同步侧栏与标题 |

配置读写走 `/api/config`（GET / PATCH，只对变更的键写 `config.update` 审计）；`sessionHoursFor(userId)` 在登录与二步验证换 session 时读取配置决定 Cookie 有效期。

## 本地启动

前置：Node ≥ 22、PostgreSQL 14+。

```bash
npm install
cp .env.example .env.local      # 填 DATABASE_URL / MASTER_KEY / SESSION_SECRET
npm run db:push                 # 或 drizzle-kit generate && drizzle-kit migrate
npm run db:seed                 # 可选：8 条演示数据
npm run dev                     # http://localhost:3000
```

生成密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
```

演示账号：`you@local / keynest123`（`npm run db:seed` 创建，务必改掉）。

## 目录

```
src/
  app/
    api/
      accounts/          # 列表、详情、reveal、versions（列表/快照/恢复）
      auth/              # 登录、二步验证、登出
      account/security/  # TOTP 启停
      audit/             # 审计查询（分组 / 搜索 / 统计）
      config/            # 工作台配置（GET / PATCH）
      sidebar/           # 侧栏计数
      services/          # 服务开关
      residential/       # 静态住宅列表/创建 + [id]、reveal、toggle、check
      security/overview/ # 安全状态快照
      servers/overview/  # 运行时 + 数据库 + 服务器类账号
    accounts/            # 主界面（服务端守卫）
    residential/  services/  security/  servers/  logs/  config/
    settings/            # 登录安全设置
    login/               # 两段式：密码 → 验证码
    icon.svg             # favicon（Keynest 钥匙标）
  components/            # app-shell、各页 view、列表、抽屉、编辑弹窗、toast、brand-logo
  lib/
    crypto.ts            # 加密原语，无业务依赖
    db.ts  schema.ts     # Drizzle
    auth.ts session.ts   # 会话（有效期读配置）
    totp.ts              # RFC 6238，无依赖
    recovery.ts          # 一次性恢复码：生成 / argon2 哈希 / 消耗
    catalog.ts           # 分类与字段模板
    logos.ts logo-data.ts # 品牌 Logo：域名/标题匹配规则 + 75 个内置矢量（Simple Icons / SVGL）
    config.ts            # 工作台配置：默认值 / 归一化 / 读写
    residential.ts proxy-access.ts   # 静态住宅元数据与归属校验
    audit-labels.ts      # 审计动作 → 中文标签 / 分组 / 风险判定
    sidebar.ts format.ts # 侧栏计数、格式化工具
scripts/seed.ts
scripts/fetch-logos.mjs  # 重新生成 logo-data.ts（联网拉 Simple Icons / SVGL）
drizzle/                 # 生成的 SQL 迁移
```

## 已验证

- `npm run build` 通过
- 8 条种子数据入库，字段全部为密文（可直接 `select value_cipher from account_fields` 查看）
- reveal 后 `audit_events` 出现对应记录
- TOTP 端到端：启用 → 登出 → 密码换 challenge → 验证码换 session → 能读账号；错误码被限流且写审计
- 版本回溯端到端：改一次生成一版 → 展开看快照 → 恢复旧版 → 字段回来且生成新版本；老快照缺 username 键时不再清空当前值
- 恢复码端到端：生成 10 个 → 库里只有密文 → 用其中一个登录成功且剩余 9 → 同一个码复用被拒 → 重新生成后回到 10；普通 6 位码不受影响
- 界面端到端（浏览器实测）：侧栏分类/标签筛选、`/` 聚焦搜索、搜索清空、按字段数排序、无结果空状态与清除筛选、抽屉版本快照、新建弹窗、设置页
- 账号页增强实测：卡片/列表切换与刷新后记忆、行内收藏切换（标签保留、更新时间不变、版本号不涨、审计 `account.favorite`）、复制账号、抽屉状态徽标与复制打勾、弹窗分类胶囊切模板、密码生成器（关符号后仅字母数字、使用此密码填入、提交建号显示「即将到期」徽标，测完已清理）
- 校验器修复：`createAccountSchema` / `createProxySchema` 的 default 不再进入 update 的 partial，避免只提交部分字段（如只改收藏、只改线路名）时把 tags 清空或把 status 重置为 active
- 控制台端到端（API 冒烟 + 浏览器实测）：静态住宅新建/显示账密/TCP 检测（可达与 ECONNREFUSED 两例）/启停/改标签保留原密码/改密码；服务总开关关闭期间 reveal、新建、启停均 403 且页面只读；`/logs` 分组筛选与关键词搜索；`/config` 改名保存后侧栏品牌即时同步并改回；`/accounts?category=ai`、`?tag=` 与清除筛选回归
- 品牌 Logo 实测：8 个演示账号在卡片 / 列表 / 详情抽屉 / 编辑弹窗标题全部命中真实矢量（OpenAI / X / Stripe / Alibaba Cloud / GitHub / Cloudflare / Gmail / Anthropic），深色品牌自动切浅色字标；弹窗改标题即时切换（输入 `Midjourney` 未收录 → 回退首字母色块，改 `Stripe` → 实时变品牌标）；侧栏、登录页与 `/icon.svg` favicon 统一为 Keynest 钥匙标

## 还没做

按优先级：

1. **导入**——CSV / 1Password 1PUX / Chrome 密码导出
2. **导出与备份**——加密备份包 + 恢复脚本
3. **主密钥轮换**——版本位留好了，缺"用新主密钥重加密全库"的迁移命令
4. **多空间**——表结构支持，UI 只有一个默认空间
5. **搜索增强**——目前是标题/账号/标签的 ILIKE，量大了要上 pg_trgm 或全文索引
6. **限流持久化**——登录与二步限流现在是进程内 Map，多实例要换 Redis
7. **恢复码使用提醒**——恢复码被动用说明验证器可能丢了，目前只在审计里能看到

## 不做什么

不做 SSO、不做 PKI/证书、不做 secret sync 到 40 个第三方、不做多租户计费。这些是给企业卖钱的功能，个人用不上，加进来只会把上面那份"还没做"的清单拖得更长。
## 界面

- 布局：左侧毛玻璃侧栏（保险箱导航 / 分类计数 / 标签云 / 设置与退出）+ 右侧内容区；900px 以下侧栏折成顶部横向滑动条
- 概览条：账号总数 / 密钥字段 / 当前视图三张数字卡，计数取自 `/api/accounts` 附带的 `counts`（全量统计，不随搜索筛选变化）
- 工具条：搜索（`⌘K` 或 `/` 聚焦、一键清空）、标签筛选胶囊、排序（最近更新 / 名称 A–Z / 字段最多）
- 卡片：头像 + 标题 + 单行账号 → 标签 → 发丝线页脚（分类 · 字段数 · 更新时间）；指针位置驱动高光（`--mx` / `--my`），悬停上浮、左侧分类色条点亮
- 卡片快捷操作：右上角 ★ 收藏、复制账号/邮箱（悬停或键盘聚焦时浮现，已收藏常显），非正常状态（即将到期/已过期/已停用）显示状态徽标
- 视图切换：卡片 / 列表两套视图，偏好存 `localStorage`（`keynest:view`）；列表视图是紧凑表格行（账号、分类、标签、状态、字段数、更新时间），窄屏自动收起次要列
- 网格末尾是虚线「新建账号」占位卡；筛选无结果时换成「没有匹配的账号」并给一键「清除筛选」
- 侧栏顶部「新建账号」快捷入口（`/accounts?new=1`，打开后参数自动抹掉）；快捷键：`⌘K` / `/` 搜索、`N` 新建、`Esc` 关闭浮层
- 最近动态：标题栏按钮打开审计抽屉，可跳转完整 `/logs`
- 新建/编辑弹窗：分类改为带色点的胶囊单选（切换分类自动换字段模板，编辑时不换）；状态胶囊（正常/即将到期/已过期/已停用）；敏感字段带「生成密码」——Web Crypto 拒绝采样 + Fisher–Yates 洗牌，长度 12–64、四组字符集可开关、实时强度与熵值、可复制或一键填入
- 详情抽屉：头部状态徽标、用户名/邮箱一键复制、网址外链图标、字段复制成功短暂打勾反馈；删除/编辑按钮带图标
- 收藏切换走 `PATCH /api/accounts/:id {favorite}` 的快捷分支：不刷新更新时间、不重写字段、不生成版本快照，审计记为 `account.favorite`
- 背景：三团极光缓慢漂移 + 星点 + 颗粒噪点，暗色不再是纯黑块；卡片 / 侧栏 / 抽屉 / 弹窗共用 `--glass-*` 玻璃变量
- 品牌图标：账号头像用真实品牌 Logo（单色矢量 + 品牌色玻璃底，`--brand` 驱动描边/光晕/径向渐变），按「网址域名 → 标题关键词 → 邮箱域名」顺序匹配，深色品牌（GitHub、X、PayPal…）按相对亮度自动换浅色字标；内置 75 个品牌，认不出来才回退首字母色块。侧栏与登录页的「K」换成 Keynest 钥匙标（`KeynestMark`，与 favicon 同款）。Logo 矢量来自 Simple Icons（CC0-1.0）与 SVGL，商标归各品牌所有，仅作账号来源标识使用
- 已知约束：`backdrop-filter` 元素不能叠 opacity 入场动画（Chromium 下整层不绘制），所以动画只改 transform
