# 参与贡献

感谢你愿意改进 Keynest！这是一个专注于**个人账号与密钥保险箱**的小而完整的项目，欢迎任何形式的贡献：报 Bug、提需求、改文档、完善界面、补充导入格式或测试。

## 行为准则

参与本项目即表示你同意遵守 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。

## 发现安全问题？

**不要开公开 Issue**，请按 [SECURITY.md](./SECURITY.md) 的私密报告流程处理。

## 报告 Bug

请使用 [Bug 报告模板](https://github.com/ewwzf/keynest/issues/new?template=bug_report.yml)，并尽量提供：

- 版本 / 提交号、部署方式（本地 `npm run dev` / 生产 `npm start` / 反向代理）
- 复现步骤与期望结果
- 浏览器控制台或服务端日志中的**脱敏**信息

> 请勿上传 `.env.local`、`MASTER_KEY`、`SESSION_SECRET`、`.knbackup`、数据库导出或任何真实账号、密码、API Key。截图前请打码或使用演示数据。

## 提出功能建议

请使用 [功能建议模板](https://github.com/ewwzf/keynest/issues/new?template=feature_request.yml)。Keynest 的范围聚焦在「账号与密钥管理」；与 Infisical / Vault 类产品相比，我们刻意不做通用应用配置同步，除非有充分理由。

## 本地开发

环境搭建、迁移、代码约定与验证清单见 [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md)。最短路径：

```bash
npm install
cp .env.example .env.local   # 按文档填入 DATABASE_URL / MASTER_KEY / SESSION_SECRET
npm run db:push && npm run db:seed
npm run dev
```

## 分支与提交

- 从 `main` 拉出短期分支：`feat/<简述>`、`fix/<简述>`、`docs/<简述>`、`refactor/<简述>`
- 提交信息使用 Conventional Commits：`feat: ...`、`fix: ...`、`docs: ...`、`refactor: ...`、`chore: ...`；描述可用中文或英文
- 一个 PR 聚焦一件事；避免混入无关的格式化改动

## 代码风格

- TypeScript strict；外部输入用 `zod` 校验
- 界面文案、注释与错误提示使用中文
- 不轻易新增运行时依赖：加密、TOTP、ZIP、CSV 等核心能力保持仓库内实现
- 样式统一写在 `src/app/globals.css`，复用 `--glass-*` 变量
- 新接口必须：带 `project_id` 空间隔离、所有者校验、跨空间返回 404、写操作与明文访问写审计（fail closed）
- 列表 / 元数据接口不得返回密文字段；明文只能通过 reveal 类接口返回

## Pull Request 清单

- [ ] `npm run typecheck` 通过
- [ ] `npm run build` 通过
- [ ] 涉及界面时附上截图或说明已做的页面回归
- [ ] 涉及数据模型时说明迁移文件与回滚方式，且 SQL 幂等
- [ ] 涉及安全相关改动时说明威胁与防护（可参考 [SECURITY.md](./SECURITY.md)）
- [ ] 没有提交任何密钥、真实凭据、备份文件或 `.env.local`
- [ ] 勾选"同意以 AGPL-3.0-only 许可贡献代码"

## 许可证

本项目以 **AGPL-3.0-only** 发布（见 [LICENSE](./LICENSE)）。提交 PR 即表示你同意你的贡献以相同许可证发布，并确认你有权这样做：

- 不要复制来源不明的代码；从其他项目借鉴时请确认许可证兼容并注明出处
- 本项目为独立实现，**不包含** Infisical 等项目的代码；请勿提交从其他仓库（尤其是 AGPL 不兼容或带企业版限制的代码）复制的片段

## 致谢

所有贡献者都会出现在 GitHub 的 Contributors 列表中；安全报告者按 [SECURITY.md](./SECURITY.md) 的披露政策致谢。