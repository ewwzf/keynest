# 部署指南

Keynest 是一个单进程的 Next.js 全栈应用 + PostgreSQL，部署只需要 Node.js 运行时与一个数据库。以下以 Linux（Ubuntu 22.04 / 24.04）为例，Windows 差异见文末。

## 1. 准备数据库

```sql
CREATE USER keynest WITH PASSWORD '换成强密码';
CREATE DATABASE keynest OWNER keynest;
```

连接串形如：`postgres://keynest:换成强密码@127.0.0.1:5432/keynest`。Keynest 的迁移会安装 `pg_trgm` 扩展，数据库属主即可执行 `CREATE EXTENSION IF NOT EXISTS pg_trgm`。

## 2. 获取代码与依赖

```bash
sudo useradd -r -m -d /opt/keynest keynest
sudo -u keynest git clone https://github.com/ewwzf/keynest.git /opt/keynest
cd /opt/keynest
sudo -u keynest npm ci
```

> `db:push` 依赖 devDependencies 里的 `drizzle-kit` / `tsx`，所以请用 `npm ci` 而不是 `--omit=dev`。

## 3. 配置环境变量

```bash
cd /opt/keynest
cp .env.example .env.local
node -e "console.log('MASTER_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(48).toString('base64'))"
```

编辑 `.env.local`：

```dotenv
DATABASE_URL=postgres://keynest:换成强密码@127.0.0.1:5432/keynest
MASTER_KEY=<32 字节 base64>
SESSION_SECRET=<48 字节 base64>
COOKIE_SECURE=1
```

- `chmod 600 .env.local`，属主为 `keynest`
- 把 `MASTER_KEY` 离线保存一份：**丢失后所有密文不可恢复**
- `COOKIE_SECURE=1` 要求通过 HTTPS 访问

## 4. 初始化数据库

```bash
cd /opt/keynest
sudo -u keynest npm run db:push      # 或按顺序手动执行 drizzle/*.sql
# 可选：导入演示数据（生产环境建议跳过，或在首次登录后立即修改演示账号）
sudo -u keynest npm run db:seed
```

## 5. 构建与进程管理

```bash
cd /opt/keynest
sudo -u keynest npm run build
```

systemd 单元示例 `/etc/systemd/system/keynest.service`：

```ini
[Unit]
Description=Keynest vault
After=network.target postgresql.service

[Service]
Type=simple
User=keynest
Group=keynest
WorkingDirectory=/opt/keynest
EnvironmentFile=/opt/keynest/.env.local
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now keynest
sudo systemctl status keynest
curl -I http://127.0.0.1:3000/login
```

> 端口通过 `package.json` 的 `start` 脚本固定为 3000；需要修改时可覆盖 `next start -p <port>`。

## 6. 反向代理与 HTTPS

### Caddy（推荐，自动签发证书）

```caddyfile
vault.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

### Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name vault.example.com;

    ssl_certificate     /etc/letsencrypt/live/vault.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/vault.example.com/privkey.pem;

    client_max_body_size 64m;      # 备份恢复接口最大接收 64MB

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name vault.example.com;
    return 301 https://$host$request_uri;
}
```

## 7. 定时自动备份

`npm run backup:auto` 读取当前空间（可用 `--project` 指定）的数据，写成与网页端同格式的 `.knbackup`，并按 `--keep` 清理旧文件，每次执行写一条 `backup.auto` 审计。

```cron
# 每天 03:30 备份，保留 14 份，日志落盘
30 3 * * * cd /opt/keynest && BACKUP_PASSPHRASE='你的备份口令' /usr/bin/npm run backup:auto -- --keep 14 >> /var/log/keynest-backup.log 2>&1
```

参数与环境变量：

| 参数 | 环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `--passphrase` | `BACKUP_PASSPHRASE` | 必填（≥8 位） | 备份口令，不写入日志或审计 |
| `--dir` | `BACKUP_DIR` | `backups/` | 输出目录，相对当前工作目录 |
| `--keep` | `BACKUP_KEEP` | `14` | 保留最新份数（1–365） |
| `--project` | `BACKUP_PROJECT` | 最早创建的空间 | 空间名称（不区分大小写）或 ID |
| `--user` | `BACKUP_USER` | 最早创建的用户 | 多用户实例按邮箱指定 |

**Windows 任务计划程序**：新建基本任务，触发器设为每天 03:30，程序填 `powershell.exe`，参数：

```
-NoProfile -Command "cd 'C:\path\to\keynest'; $env:BACKUP_PASSPHRASE='...'; npm run backup:auto -- --keep 14"
```

**数据库冷备份**（与 `.knbackup` 互为补充）：

```cron
15 3 * * * pg_dump "$DATABASE_URL" | gzip > /var/backups/keynest-db-$(date +\%F).sql.gz
```

## 8. 升级

```bash
cd /opt/keynest
sudo -u keynest git pull --ff-only
sudo -u keynest npm ci
sudo -u keynest npm run db:push
sudo -u keynest npm run typecheck && sudo -u keynest npm run build
sudo systemctl restart keynest
```

- 升级前建议先手动跑一次 `npm run backup:auto` 或网页端导出 `.knbackup`
- 数据库迁移是幂等 SQL；升级后重启服务使新构建生效

## 9. 主密钥轮换

```bash
# 演练：只解密 + 重加密校验，不写库
MASTER_KEY_OLD=<旧> MASTER_KEY_NEW=<新> npm run key:rotate -- --dry-run

# 正式轮换（单事务重写 5 类密文 + 写 system.key_rotate 审计）
MASTER_KEY_OLD=<旧> MASTER_KEY_NEW=<新> npm run key:rotate

# 把 .env.local 里的 MASTER_KEY 改成新值并重启
sudo systemctl restart keynest
```

旧主密钥轮换后无法再解开任何密文，可安全销毁；请确保新主密钥已离线备份。

## 10. 上线检查清单

- [ ] HTTPS 正常，HTTP 自动跳转
- [ ] `.env.local` 权限 600，`COOKIE_SECURE=1`
- [ ] 已修改演示账号（或未 seed）
- [ ] 已启用 TOTP 并保存恢复码
- [ ] `/logs` 可看到登录与操作记录
- [ ] `npm run backup:auto` 手动执行成功，`.knbackup` 可下载并能在测试环境恢复
- [ ] 数据库与 `backups/` 目录均有异地备份
- [ ] 完成 [SECURITY.md](../SECURITY.md) 的加固清单