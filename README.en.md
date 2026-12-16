<div align="center">

<img src="./docs/screenshots/01-accounts.png" alt="Keynest — All accounts view" width="880" />

<br />

# Keynest

**A self-hosted vault for personal accounts and secrets** — AI accounts, email inboxes, cloud consoles, API keys, tokens and residential proxy lines, all kept in one field-level encrypted vault.

[![License](https://img.shields.io/badge/License-AGPL--3.0--only-3B82F6?style=flat-square)](./LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org)

[中文 README](./README.md) · [Architecture (中文)](./docs/ARCHITECTURE.md) · [API (中文)](./docs/API.md) · [Deployment (中文)](./docs/DEPLOYMENT.md) · [Security](./SECURITY.md)

</div>

---

## Why Keynest

A solo builder today juggles dozens of accounts: OpenAI / Claude / Gemini, Gmail / Outlook, GitHub, Stripe, Aliyun, VPS boxes — with passwords, API keys, tokens, cookies and 2FA backup codes scattered across browsers, notes and chat logs.

Keynest is an independent, from-scratch implementation (it does **not** contain Infisical code) focused only on account & secret management:

- **Encrypted before storage** — every field is encrypted with AES-256-GCM using a per-account key derived via HKDF from the master key. The database stores ciphertext only.
- **One plaintext exit** — plaintext is returned only by `POST /api/accounts/:id/reveal`, which writes an audit event first; if the audit write fails, nothing is returned (fail closed).
- **A complete management experience** — 8 categories with field templates, tags, favorites, card/list views, multi-keyword search, version history & restore, and a global command palette.
- **Security taken seriously** — TOTP two-step login, one-time recovery codes with usage reminders, database-backed rate limiting, configurable session lifetime, online master-key rotation.
- **Your data stays yours** — multi-space isolation, encrypted `.knbackup` backups, CSV export gated by password re-verification, scheduled auto-backup with retention rotation.

## Features

- **Vault & crypto**: field-level AES-256-GCM (`[1B version][12B IV][16B GCM tag][ciphertext]`), HKDF-SHA256 per account (`info = account:<accountId>`), AAD bound to `accountId:fieldKey:v1`, soft delete, master-key rotation script (`npm run key:rotate`, with `--dry-run`).
- **Account management**: 8 categories (AI, Email, Cloud, Developer, Social, Payment, Server, Other) with field templates, custom fields, secret masks, tags, status (active / expiring / expired / disabled), built-in password generator, card/list views with remembered preference.
- **Search**: up to 8 space-separated keywords (AND across keywords, OR across title / username / url / notes / tags), `pg_trgm` GIN indexes, `% _ \` escaped.
- **Two-step login (TOTP, RFC 6238)**: password step issues only a 5-minute challenge; the session cookie is issued after the 6-digit code passes. 10 one-time `XXXX-XXXX` recovery codes, each argon2id-hashed and stored as an encrypted list; shown once. Rate limits persisted in PostgreSQL (login 5/min, TOTP 5/5min).
- **Multi-space**: separate accounts, fields, versions, proxies, config and backups per space; cross-space access returns 404; at least one space is kept and non-empty spaces cannot be deleted.
- **Version history**: every change writes an encrypted snapshot to `account_versions`; restoring creates a new version too.
- **Import**: Keynest / Chrome / Edge / Bitwarden / LastPass / generic CSV (RFC 4180), 1Password 1PUX (built-in dependency-free ZIP reader), `.knbackup`.
- **Export & backup**: `.knbackup` (scrypt N=32768, r=8, p=1 → AES-256-GCM, AAD `keynest-backup:v1`), Keynest CSV, Chrome / Edge CSV; scheduled `npm run backup:auto` with retention and `backup.auto` audit events.
- **Consoles**: `/accounts` vault, `/spaces`, `/residential` (residential proxy credential vault + TCP reachability probe), `/services` (service kill switch), `/security` (security overview), `/servers` (runtime + PostgreSQL overview), `/logs` (audit stream), `/config` (workspace config), `/settings` (TOTP & recovery codes).
- **UI**: dark glassmorphism with a starry aurora backdrop, hand-written CSS (no Tailwind), 75 real brand logos (Simple Icons / SVGL), `⌘K` / `Ctrl+K` command palette, `/` search, `N` new, `Esc` close. Interface copy is in Chinese.

## Screenshots

| Account detail · version history | Import / export & auto-backup |
| :---: | :---: |
| ![Account detail](docs/screenshots/02-account-detail.png) | ![Import export](docs/screenshots/06-transfer.png) |
| **Spaces** | **Security overview** |
| ![Spaces](docs/screenshots/03-spaces.png) | ![Security](docs/screenshots/04-security.png) |
| **Residential proxy** | **Command palette ⌘K** |
| ![Residential](docs/screenshots/05-residential.png) | ![Command palette](docs/screenshots/07-command-palette.png) |

## Architecture

```mermaid
flowchart LR
  UI["Next.js App Router UI"] --> Proxy["src/proxy.ts session guard"]
  Proxy --> API["Route Handlers /api/* (41 handlers)"]
  API --> Crypto["crypto.ts AES-256-GCM + HKDF"]
  API --> Audit["audit.ts (fail closed)"]
  API --> Backup["backup.ts scrypt + AES-256-GCM"]
  Crypto --> DB[("PostgreSQL 17<br/>Drizzle ORM · pg_trgm")]
  Audit --> DB
  Backup --> DB
  Scripts["scripts/* seed · key:rotate · auto-backup"] --> DB
```

- Plaintext path: session guard → ownership & space check → decrypt single field → write audit → return plaintext.
- Detailed design (Chinese): [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) · API reference: [docs/API.md](./docs/API.md) · Deployment: [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

## Quick start

Requirements: Node.js ≥ 22, PostgreSQL ≥ 14 (17 verified), npm ≥ 10.

```bash
git clone https://github.com/ewwzf/keynest.git
cd keynest
npm install
cp .env.example .env.local

node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"   # SESSION_SECRET
# edit .env.local with DATABASE_URL, MASTER_KEY, SESSION_SECRET

npm run db:push     # sync schema & indexes (or apply drizzle/*.sql in order)
npm run db:seed     # optional demo data: you@local / keynest123
npm run dev         # http://localhost:3000
```

Production: `npm run build && npm start`, then put it behind an HTTPS reverse proxy with `COOKIE_SECURE=1`. See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

| Script | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Dev server / production build / start (port 3000) |
| `npm run typecheck` | TypeScript check |
| `npm run db:push` / `db:seed` | Sync schema / seed demo data |
| `npm run key:rotate` | Rotate master key (try `-- --dry-run` first) |
| `npm run backup:auto` | Scheduled encrypted backup (requires `BACKUP_PASSPHRASE`) |

## Roadmap

- [x] v0.1.0 — field-level encrypted vault, reveal-only plaintext exit, TOTP & recovery codes, version history, multi-space, import/export/backup, six consoles, command palette, real brand logos
- [ ] External sync: push selected fields to CI / server `.env` or webhooks
- [ ] Redis-backed cache & rate limiting for larger deployments
- [ ] Team members and folder-level RBAC
- [ ] WebAuthn / Passkey as a second factor
- [ ] Official Docker Compose template

## Security & contributing

- Security model, threat boundaries and self-hosting hardening checklist: [SECURITY.md](./SECURITY.md)
- **Do not open public issues for vulnerabilities** — use [GitHub private vulnerability reporting](https://github.com/ewwzf/keynest/security/advisories/new).
- Contributions are welcome; please read [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) first (both in Chinese).
- Changelog: [CHANGELOG.md](./CHANGELOG.md).

## License

Keynest is licensed under **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)** — see [LICENSE](./LICENSE). If you distribute a modified version, or let users interact with a modified version over a network, you must offer them the corresponding source under AGPL section 13.

Keynest is an independent implementation and contains no Infisical code. Brand names and logos are used only to identify account providers; vector icons come from [Simple Icons](https://simpleicons.org/) (CC0-1.0) and [SVGL](https://svgl.app/), trademarks belong to their respective owners.