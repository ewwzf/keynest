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