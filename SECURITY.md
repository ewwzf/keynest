# 安全策略

## 支持的版本

| 版本 | 是否接收安全修复 |
| --- | --- |
| `0.1.x`（当前） | ✅ |
| `< 0.1` | ❌ |

## 报告漏洞

**请不要通过公开 Issue 报告安全问题。**

- 首选方式：通过 GitHub 私密漏洞报告提交 —— <https://github.com/ewwzf/keynest/security/advisories/new>
- 报告中请尽量包含：受影响的版本 / 提交、复现步骤、影响评估、可能的修复建议（如有）
- 这是个人维护的项目，会尽力在 72 小时内确认收到，并在修复发布后公开致谢（如你愿意）
- 请勿在漏洞修复前公开细节或 PoC

## 安全模型

### 保护目标

1. **数据库泄露不直接泄露凭据**：`accounts` 表只有标题、分类、标签等元数据；密码、API Key、Token、Cookie、2FA 备份码全部在 `account_fields.value_cipher` 中逐字段加密
2. **密文不可跨账号 / 跨字段挪用**：HKDF 按 `account:<id>` 派生每账号独立密钥，AES-GCM 的 AAD 绑定 `accountId:fieldKey:v1`
3. **明文访问可追溯且不可绕过审计**：`POST /api/accounts/:id/reveal` 是唯一明文出口，固定顺序 鉴权 → 归属校验 → 解密 → 写审计；审计写失败则中止返回（fail closed）
4. **列表页不接触密文**：列表与详情元数据只读非敏感列；敏感字段在界面默认掩码
5. **登录与二步验证**：口令 argon2id 哈希；TOTP 启用后，密码正确只返回 5 分钟短命 challenge，**不下发会话 Cookie**；动态码正确才签发正式会话
6. **恢复码**：10 个一次性码，每个单独 argon2id 哈希，整体再用 AES-GCM 加密落库；明文只在生成时展示一次；校验不提前退出防计时侧信道
7. **暴力破解**：登录（5 次/分钟）与 TOTP（5 次/5 分钟）限流计数落 `rate_limits` 表，重启与多进程共享；被限流返回 429 并写审计
8. **备份**：`.knbackup` 用口令经 `scrypt(N=32768, r=8, p=1)` 派生密钥 + AES-256-GCM 加密，文件内无明文，口令不落盘
9. **主密钥轮换**：`npm run key:rotate` 先在内存里全量解密再重加密，单事务更新 + 审计，任何一条解不开即中止
10. **空间隔离**：所有账号、字段、版本、线路、配置、备份查询都带 `project_id`，跨空间访问返回 404

### 加密参数

| 项 | 取值 |
| --- | --- |
| 对称加密 | AES-256-GCM |
| 密文格式 | `[1B 版本][12B IV][16B GCM tag][密文]` |
| 密钥派生（字段） | HKDF-SHA256，`info = "account:<accountId>"` |
| 字段 AAD | `accountId:fieldKey:v1` |
| 恢复码密文 AAD | `user:<id>:recovery` |
| 备份 KDF | scrypt，N=32768，r=8，p=1，128-bit salt |
| 备份加密 | AES-256-GCM，随机 12B IV，AAD `keynest-backup:v1` |
| 会话 | `jose` 签名 JWT，HttpOnly Cookie，有效期 1–168 小时可配 |
| 口令哈希 | argon2id |

### 不在防护范围内

Keynest 定位为**个人自托管保险箱**，以下场景不在防护模型内：

- 攻击者已获得主机 root / 同权限代码执行（可读取环境变量中的 `MASTER_KEY` 与进程内存）
- 攻击者已控制已登录的浏览器会话或浏览器扩展
- 物理访问已解锁的设备
- 弱主密钥、弱登录口令、弱备份口令，或把 `MASTER_KEY` 与数据库 / 备份放在同一台机器且无隔离
- 自托管配置错误：未启用 HTTPS 却对外暴露、未设置 `COOKIE_SECURE=1`、继续使用演示账号 `you@local / keynest123`
- 第三方品牌 Logo 仅作账号来源标识，不涉及凭据安全

## 自托管加固清单

- [ ] 使用 HTTPS 反向代理（Caddy / Nginx），并设置 `COOKIE_SECURE=1`
- [ ] 用强随机值生成 `MASTER_KEY`（32 字节）与 `SESSION_SECRET`（48 字节），不要提交到 git
- [ ] **单独离线备份 `MASTER_KEY`**：丢失后所有密文不可恢复
- [ ] 修改或删除演示账号，关闭公开注册入口（项目本身没有注册接口）
- [ ] 启用 TOTP 两步验证，并妥善保存 10 个一次性恢复码
- [ ] 数据库只监听内网 / 本机；限制 `DATABASE_URL` 对应账号的权限
- [ ] `.knbackup` 与备份口令分开保存；定期验证备份可恢复
- [ ] 自动备份至少保留 14 份，并监控 `backup.auto` 审计是否按时出现
- [ ] 定期查看 `/logs` 与 `/security`：异常登录失败、恢复码使用、明文访问
- [ ] 怀疑主密钥泄露时立即执行 `npm run key:rotate` 并轮换数据库口令

## 依赖与供应链

- 运行时依赖保持最小：`next`、`react`、`drizzle-orm`、`pg`、`jose`、`argon2`、`zod` 等
- 加密、TOTP、ZIP 读取、CSV 解析均为仓库内实现，不引第三方加密 / 认证 / 解压库
- GitHub Actions 仅运行 `npm ci`、`npm run typecheck`、`npm run build`；Dependabot 每周检查 npm 与 Actions 更新
- 仓库不包含 `.env.local`、备份文件或任何真实凭据；`.gitignore` 已忽略 `.env*`（仅保留 `.env.example`）与 `backups/`

## 披露政策

收到报告后会在私密 Security Advisory 中跟进，修复发布后在该 Advisory 与 `CHANGELOG.md` 中致谢报告者（除非你希望匿名）。