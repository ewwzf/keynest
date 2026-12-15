// 审计动作的中文标签与分组。客户端/服务端都能引，纯常量无副作用。

export const ACTION_LABEL: Record<string, string> = {
  "auth.login": "登录",
  "auth.logout": "登出",
  "auth.password_ok_totp_required": "密码通过 · 等待验证码",
  "auth.totp": "两步验证登录",
  "auth.totp_failed": "验证码错误",
  "auth.totp_recovery_used": "恢复码登录",
  "auth.totp_recovery_failed": "恢复码无效",
  "account.create": "新建账号",
  "account.update": "更新账号",
  "account.favorite": "切换收藏",
  "account.delete": "删除账号",
  "account.import": "批量导入账号",
  "account.reveal": "查看字段",
  "account.version_view": "查看历史版本",
  "account.version_restore": "回滚到旧版本",
  "backup.export": "导出备份 / 数据",
  "backup.restore": "从备份恢复",
  "backup.auto": "计划任务自动备份",
  "project.create": "新建空间",
  "project.update": "更新空间",
  "project.delete": "删除空间",
  "project.switch": "切换空间",
  "system.key_rotate": "轮换主密钥",
  "security.totp_begin": "开始绑定验证器",
  "security.totp_enabled": "启用两步验证",
  "security.totp_disabled": "关闭两步验证",
  "security.totp_disable_failed": "关闭两步失败",
  "security.recovery_codes_created": "生成恢复码",
  "security.recovery_codes_regenerated": "重新生成恢复码",
  "security.recovery_codes_failed": "恢复码操作失败",
  "security.recovery_alert_dismissed": "忽略恢复码提醒",
  "residential.create": "新增住宅 IP",
  "residential.update": "更新住宅 IP",
  "residential.delete": "删除住宅 IP",
  "residential.reveal": "查看住宅 IP 账密",
  "residential.toggle": "切换线路启停",
  "residential.check": "检测线路连通性",
  "service.toggle": "切换服务开关",
  "config.update": "更新配置"
};

export type AuditGroup = "auth" | "account" | "security" | "residential" | "system";

export const AUDIT_GROUPS: { id: "all" | AuditGroup; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "auth", label: "登录" },
  { id: "account", label: "账号" },
  { id: "security", label: "安全" },
  { id: "residential", label: "住宅" },
  { id: "system", label: "系统" }
];

export const actionLabel = (action: string): string => ACTION_LABEL[action] ?? action;

export const actionGroup = (action: string): AuditGroup => {
  const prefix = action.split(".")[0];
  if (prefix === "auth") return "auth";
  if (prefix === "account") return "account";
  if (prefix === "security") return "security";
  if (prefix === "residential") return "residential";
  return "system";
};

// 风险类事件：验证码/恢复码/关闭二步失败等
export const RISK_ACTIONS = [
  "auth.totp_failed",
  "auth.totp_recovery_failed",
  "security.totp_disable_failed",
  "security.recovery_codes_failed"
] as const;

export const isRiskAction = (action: string): boolean => (RISK_ACTIONS as readonly string[]).includes(action);

// 产生明文出口的动作（明文访问审计）
export const REVEAL_ACTIONS = ["account.reveal", "residential.reveal", "account.version_view", "backup.export"] as const;