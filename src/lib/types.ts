export type FieldMeta = { key: string; label: string | null; isSecret: boolean };

export type AccountListItem = {
  id: string;
  title: string;
  category: string;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  status: string;
  favorite: boolean;
  updatedAt: string;
  fields: FieldMeta[];
};

export type AccountDetail = {
  id: string;
  title: string;
  category: string;
  username: string | null;
  url: string | null;
  notes: string | null;
  tags: string[];
  status: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  fields: FieldMeta[];
};

export type AuditRow = {
  id: string;
  action: string;
  fieldKey: string | null;
  createdAt: string;
  ip: string | null;
  actorEmail: string | null;
  accountId: string | null;
  accountTitle: string | null;
};

// 版本快照：存的是「当时这一份账号的完整明文状态」，整份加密后落库。
// fields.value 允许空串（历史遗留数据），恢复时会被跳过。
export type SnapshotField = { key: string; label: string | null; value: string; isSecret: boolean };

export type AccountSnapshot = {
  title?: string;
  category?: string;
  username?: string | null;
  url?: string | null;
  notes?: string | null;
  tags?: string[];
  status?: string;
  fields?: SnapshotField[];
};

export type VersionSummary = {
  id: string;
  version: number;
  createdAt: string;
  actorEmail: string | null;
};