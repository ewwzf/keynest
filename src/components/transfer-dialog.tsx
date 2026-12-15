"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { CATEGORIES, categoryAccent, categoryLabel, type CategoryId } from "@/lib/catalog";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  CSV_FORMAT_LABEL,
  guessCategory,
  parseImportCsv,
  type CsvFormat,
  type ImportDraft
} from "@/lib/transfer";
import { parse1pux } from "@/lib/transfer-1pux";
import { isZipBytes } from "@/lib/zip";

import { BrandLogo } from "./brand-logo";
import { Icon } from "./icons";

type ImportResult = {
  kind: "csv" | "backup";
  imported: number;
  skipped: number;
  proxies?: number;
  skippedProxies?: number;
  invalid?: number;
};

type Props = {
  onClose: () => void;
  onImported: () => void;
  notify: (message: string) => void;
};

const downloadFile = (filename: string, content: string, mime: string) => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export function TransferDialog({ onClose, onImported, notify }: Props) {
  const [tab, setTab] = useState<"import" | "export">("import");

  // ---------- 导入状态 ----------
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [mode, setMode] = useState<"idle" | "csv" | "backup">("idle");
  const [format, setFormat] = useState<CsvFormat | null>(null);
  const [drafts, setDrafts] = useState<ImportDraft[]>([]);
  const [backupText, setBackupText] = useState("");
  const [autoCategory, setAutoCategory] = useState(true);
  const [fallbackCategory, setFallbackCategory] = useState<CategoryId>("other");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);
  const [p1uxSkipped, setP1uxSkipped] = useState<{ archived: number; attachments: number } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---------- 导出状态 ----------
  const [expPass, setExpPass] = useState("");
  const [expPass2, setExpPass2] = useState("");
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupExportError, setBackupExportError] = useState<string | null>(null);
  const [csvFlavor, setCsvFlavor] = useState<"keynest" | "chrome">("keynest");
  const [csvPassword, setCsvPassword] = useState("");
  const [exportingCsv, setExportingCsv] = useState(false);
  const [csvExportError, setCsvExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "import") setLastExport(null);
  }, [tab]);

  const effectiveCategory = (draft: ImportDraft): CategoryId =>
    draft.category ?? (autoCategory ? guessCategory(draft.title, draft.url) : fallbackCategory);

  const previewRows = useMemo(
    () => drafts.slice(0, 6).map((draft) => ({ draft, category: effectiveCategory(draft) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drafts, autoCategory, fallbackCategory]
  );
  const draftsWithPassword = useMemo(() => drafts.filter((draft) => draft.fields.length > 0).length, [drafts]);

  const resetFile = () => {
    setFileName(null);
    setMode("idle");
    setFormat(null);
    setDrafts([]);
    setBackupText("");
    setBackupPassphrase("");
    setP1uxSkipped(null);
    setImportError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFile = async (file: File) => {
    setImportResult(null);
    setImportError(null);
    setMode("idle");
    setFormat(null);
    setDrafts([]);
    setBackupText("");
    setBackupPassphrase("");
    setP1uxSkipped(null);
    setFileName(file.name);

    try {
      if (file.size > 24 * 1024 * 1024) {
        setImportError("文件超过 24MB，请拆分后再导入");
        return;
      }
      const buffer = new Uint8Array(await file.arrayBuffer());

      // 1Password 1PUX：先按扩展名 / ZIP 魔数识别，二进制文件不能先当文本读
      if (file.name.toLowerCase().endsWith(".1pux") || isZipBytes(buffer)) {
        try {
          const parsed = await parse1pux(buffer);
          if (parsed.drafts.length === 0) {
            setImportError("1PUX 里没有可导入的有效条目（可能都是归档条目或空条目）");
            return;
          }
          setFormat("1pux");
          setDrafts(parsed.drafts);
          setP1uxSkipped({ archived: parsed.skipped.archived, attachments: parsed.skipped.attachments });
          setMode("csv");
          return;
        } catch (error) {
          setImportError(error instanceof Error ? `1PUX 解析失败：${error.message}` : "1PUX 解析失败");
          return;
        }
      }

      const text = new TextDecoder("utf-8").decode(buffer);
      const trimmed = text.trim();
      if (!trimmed) {
        setImportError("文件是空的");
        return;
      }

      if (trimmed.startsWith("{")) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          setImportError("JSON 文件解析失败");
          return;
        }
        const record = parsed as { format?: string; version?: number };
        if (record.format === BACKUP_FORMAT) {
          if (record.version !== BACKUP_VERSION) {
            setImportError(`不支持的备份版本 v${String(record.version)}（当前只认 v${BACKUP_VERSION}）`);
            return;
          }
          setBackupText(trimmed);
          setMode("backup");
          return;
        }
        setImportError("无法识别的 JSON 文件：这里只接受 Keynest 加密备份（.knbackup）或 CSV");
        return;
      }

      const parsedCsv = parseImportCsv(text);
      if (parsedCsv.drafts.length === 0) {
        setImportError("没有解析出任何账号行。检查表头是否包含 name / title、username、password 等列");
        return;
      }
      setFormat(parsedCsv.format);
      setDrafts(parsedCsv.drafts);
      setMode("csv");
    } catch {
      setImportError("读取文件失败");
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const onDropzoneKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const submitCsvImport = async () => {
    if (drafts.length === 0) return;
    setImportError(null);
    setImporting(true);
    try {
      const items = drafts.map((draft) => ({
        title: draft.title,
        category: effectiveCategory(draft),
        username: draft.username,
        url: draft.url,
        notes: draft.notes,
        tags: draft.tags,
        fields: draft.fields
      }));
      const response = await fetch("/api/accounts/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items, skipDuplicates, source: format ?? "csv" })
      });
      const data = (await response.json().catch(() => null)) as
        | { imported?: number; skipped?: number; error?: string }
        | null;
      if (!response.ok) {
        setImportError(data?.error ?? "导入失败");
        return;
      }
      const result: ImportResult = { kind: "csv", imported: data?.imported ?? 0, skipped: data?.skipped ?? 0 };
      setImportResult(result);
      resetFile();
      onImported();
      notify(`已导入 ${result.imported} 条账号`);
    } catch {
      setImportError("网络异常，请重试");
    } finally {
      setImporting(false);
    }
  };

  const submitBackupRestore = async () => {
    if (!backupPassphrase) {
      setImportError("请输入备份口令");
      return;
    }
    setImportError(null);
    setImporting(true);
    try {
      const response = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passphrase: backupPassphrase, file: backupText, skipDuplicates })
      });
      const data = (await response.json().catch(() => null)) as
        | {
            accounts?: number;
            skippedAccounts?: number;
            proxies?: number;
            skippedProxies?: number;
            invalid?: number;
            error?: string;
          }
        | null;
      if (!response.ok) {
        setImportError(data?.error ?? "恢复失败");
        return;
      }
      const result: ImportResult = {
        kind: "backup",
        imported: data?.accounts ?? 0,
        skipped: data?.skippedAccounts ?? 0,
        proxies: data?.proxies ?? 0,
        skippedProxies: data?.skippedProxies ?? 0,
        invalid: data?.invalid ?? 0
      };
      setImportResult(result);
      resetFile();
      onImported();
      notify(`已从备份恢复 ${result.imported} 条账号`);
    } catch {
      setImportError("网络异常，请重试");
    } finally {
      setImporting(false);
    }
  };

  const exportBackup = async () => {
    setBackupExportError(null);
    setLastExport(null);
    if (expPass.length < 8) {
      setBackupExportError("备份口令至少 8 位");
      return;
    }
    if (expPass !== expPass2) {
      setBackupExportError("两次输入的口令不一致");
      return;
    }
    setExportingBackup(true);
    try {
      const response = await fetch("/api/backup/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format: "encrypted", passphrase: expPass })
      });
      const data = (await response.json().catch(() => null)) as
        | { filename?: string; content?: string; mime?: string; error?: string }
        | null;
      if (!response.ok || !data?.filename || typeof data.content !== "string") {
        setBackupExportError(data?.error ?? "导出失败");
        return;
      }
      downloadFile(data.filename, data.content, data.mime ?? "application/json");
      setLastExport(`已下载 ${data.filename}，请和口令分开保存`);
      setExpPass("");
      setExpPass2("");
      notify("加密备份已导出");
    } catch {
      setBackupExportError("网络异常，请重试");
    } finally {
      setExportingBackup(false);
    }
  };

  const exportCsv = async () => {
    setCsvExportError(null);
    setLastExport(null);
    if (!csvPassword) {
      setCsvExportError("请输入当前登录密码");
      return;
    }
    setExportingCsv(true);
    try {
      const response = await fetch("/api/backup/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format: "csv", flavor: csvFlavor, password: csvPassword })
      });
      const data = (await response.json().catch(() => null)) as
        | { filename?: string; content?: string; mime?: string; error?: string }
        | null;
      if (!response.ok || !data?.filename || typeof data.content !== "string") {
        setCsvExportError(data?.error ?? "导出失败");
        return;
      }
      // Keynest CSV 开头加 BOM，Excel 打开中文不乱码；Chrome 兼容 CSV 不加，避免表头识别异常
      const content = csvFlavor === "keynest" ? `\uFEFF${data.content}` : data.content;
      downloadFile(data.filename, content, data.mime ?? "text/csv;charset=utf-8");
      setLastExport(`已下载 ${data.filename}（未加密，用完请删除）`);
      setCsvPassword("");
      notify("CSV 已导出");
    } catch {
      setCsvExportError("网络异常，请重试");
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="modal">
      <div className="overlay" onClick={onClose} />
      <div className="modal-card transfer-card" role="dialog" aria-modal="true" aria-label="导入与导出">
        <div className="modal-head">
          <div className="modal-head-main">
            <span className="transfer-head-ico">
              <Icon name="database" size={16} />
            </span>
            <div className="modal-title">导入与导出</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="seg" role="tablist" aria-label="导入或导出">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "import"}
            className="seg-btn"
            data-active={tab === "import"}
            onClick={() => setTab("import")}
          >
            <Icon name="upload" size={13} />
            导入 / 恢复
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "export"}
            className="seg-btn"
            data-active={tab === "export"}
            onClick={() => setTab("export")}
          >
            <Icon name="download" size={13} />
            导出 / 备份
          </button>
        </div>

        {tab === "import" ? (
          <div className="transfer-pane">
            {importResult ? (
              <div className="transfer-result" role="status">
                <span className="transfer-result-ico">
                  <Icon name="check" size={15} />
                </span>
                <div className="transfer-result-copy">
                  <strong>{importResult.kind === "backup" ? "备份恢复完成" : "导入完成"}</strong>
                  <span>
                    {importResult.kind === "backup"
                      ? `账号 ${importResult.imported} 条${importResult.skipped ? `（跳过重复 ${importResult.skipped} 条）` : ""}，静态住宅线路 ${importResult.proxies ?? 0} 条${importResult.skippedProxies ? `（跳过重复 ${importResult.skippedProxies} 条）` : ""}${importResult.invalid ? `，忽略无效条目 ${importResult.invalid} 条` : ""}`
                      : `已导入 ${importResult.imported} 条账号${importResult.skipped ? `，跳过重复 ${importResult.skipped} 条` : ""}`}
                  </span>
                </div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setImportResult(null)}>
                  继续导入
                </button>
              </div>
            ) : null}

            <div
              className="dropzone"
              data-drag={dragging}
              role="button"
              tabIndex={0}
              aria-label="选择或拖入要导入的文件"
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={onDropzoneKey}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".1pux,.csv,.knbackup,.json,.txt,text/csv,application/json"
                style={{ display: "none" }}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
              <span className="dropzone-ico">
                <Icon name={mode === "idle" ? "upload" : "check"} size={18} />
              </span>
              <div className="dropzone-title">{fileName ? `已选择：${fileName}` : "把文件拖到这里，或点击选择"}</div>
              <div className="dropzone-sub">
                支持 1Password 1PUX、Chrome / Edge、Bitwarden、LastPass 导出的 CSV，Keynest 自己导出的 CSV，以及 .knbackup 加密备份
              </div>
            </div>

            {mode === "csv" ? (
              <>
                <div className="transfer-meta">
                  <span className="meta-pill">{CSV_FORMAT_LABEL[format ?? "generic"]}</span>
                  <span className="meta-pill">{drafts.length} 条账号</span>
                  <span className="meta-pill">{draftsWithPassword} 条带密钥 / 密码</span>
                  {p1uxSkipped && p1uxSkipped.archived > 0 ? (
                    <span className="meta-pill meta-pill-quiet">已跳过归档 {p1uxSkipped.archived} 条</span>
                  ) : null}
                  {p1uxSkipped && p1uxSkipped.attachments > 0 ? (
                    <span className="meta-pill meta-pill-quiet">{p1uxSkipped.attachments} 个附件未导入</span>
                  ) : null}
                </div>

                <div className="preview-table" role="table" aria-label="导入预览">
                  <div className="preview-row preview-head" role="row">
                    <span>账号</span>
                    <span>分类</span>
                    <span>字段</span>
                  </div>
                  {previewRows.map(({ draft, category }, index) => (
                    <div className="preview-row" role="row" key={`${draft.title}-${index}`}>
                      <span className="preview-main">
                        <BrandLogo title={draft.title} url={draft.url} username={draft.username} category={category} size="sm" />
                        <span className="preview-id">
                          <span className="preview-title">{draft.title}</span>
                          <span className="preview-sub">{draft.username ?? draft.url ?? "—"}</span>
                        </span>
                      </span>
                      <span className="preview-cat">
                        <span className="chip-dot" style={{ color: categoryAccent(category) }} />
                        {categoryLabel(category)}
                        {!draft.category && autoCategory ? <span className="preview-auto">自动</span> : null}
                      </span>
                      <span className="preview-fields">
                        {draft.fields.length > 0 ? `${draft.fields.length} 个` : "—"}
                      </span>
                    </div>
                  ))}
                  {drafts.length > previewRows.length ? (
                    <div className="preview-more">还有 {drafts.length - previewRows.length} 条未显示，将一并导入</div>
                  ) : null}
                </div>

                <div className="transfer-options">
                  <label className="check-line">
                    <input type="checkbox" checked={autoCategory} onChange={(event) => setAutoCategory(event.target.checked)} />
                    <span>
                      自动识别分类
                      <span className="dim">（按品牌 / 关键词猜 AI、邮箱、云服务等）</span>
                    </span>
                  </label>
                  {!autoCategory ? (
                    <label className="transfer-select">
                      <span className="lbl">统一归到</span>
                      <select
                        className="select select-sm"
                        value={fallbackCategory}
                        onChange={(event) => setFallbackCategory(event.target.value as CategoryId)}
                        aria-label="默认分类"
                      >
                        {CATEGORIES.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <label className="check-line">
                    <input type="checkbox" checked={skipDuplicates} onChange={(event) => setSkipDuplicates(event.target.checked)} />
                    <span>
                      跳过重复账号
                      <span className="dim">（标题和账号都相同的，视为已存在）</span>
                    </span>
                  </label>
                </div>

                {importError ? <div className="form-error">{importError}</div> : null}

                <div className="transfer-actions">
                  <button type="button" className="btn btn-ghost" onClick={resetFile} disabled={importing}>
                    重新选择
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void submitCsvImport()} disabled={importing}>
                    {importing ? "导入中…" : `导入 ${drafts.length} 条账号`}
                  </button>
                </div>
              </>
            ) : null}

            {mode === "backup" ? (
              <>
                <div className="transfer-meta">
                  <span className="meta-pill">Keynest 加密备份 · v{BACKUP_VERSION}</span>
                  <span className="meta-pill">AES-256-GCM + scrypt</span>
                </div>
                <div className="notice">
                  <Icon name="lock" size={14} />
                  <span>
                    输入导出这份备份时设置的口令来解密。恢复会在当前空间里新建账号和静态住宅线路，不会覆盖已有数据。
                  </span>
                </div>
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <div className="full">
                    <label className="lbl" htmlFor="restore-pass">
                      备份口令
                    </label>
                    <input
                      id="restore-pass"
                      type="password"
                      className="input"
                      value={backupPassphrase}
                      onChange={(event) => setBackupPassphrase(event.target.value)}
                      placeholder="导出备份时设置的口令"
                      autoComplete="off"
                      autoFocus
                    />
                  </div>
                </div>
                <div className="transfer-options">
                  <label className="check-line">
                    <input type="checkbox" checked={skipDuplicates} onChange={(event) => setSkipDuplicates(event.target.checked)} />
                    <span>
                      跳过已存在的账号与线路
                      <span className="dim">（标题 + 用户名相同；线路为名称 + 地址 + 端口相同）</span>
                    </span>
                  </label>
                </div>
                {importError ? <div className="form-error">{importError}</div> : null}
                <div className="transfer-actions">
                  <button type="button" className="btn btn-ghost" onClick={resetFile} disabled={importing}>
                    重新选择
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void submitBackupRestore()}
                    disabled={importing || !backupPassphrase}
                  >
                    {importing ? "解密并恢复中…" : "解密并恢复"}
                  </button>
                </div>
              </>
            ) : null}

            {mode === "idle" && !importResult ? (
              <>
                {importError ? <div className="form-error">{importError}</div> : null}
                <div className="transfer-hint">
                  导入进来的每条账号都会像手动新建的一样：字段逐个加密落库，并生成 v1 版本快照。导入动作记录在操作日志里（
                  <span className="mono">account.import</span>）。
                </div>
              </>
            ) : null}
            {mode === "idle" && importResult && importError ? <div className="form-error">{importError}</div> : null}
          </div>
        ) : (
          <div className="transfer-pane">
            <section className="export-block">
              <div className="export-head">
                <span className="export-ico">
                  <Icon name="shield" size={15} />
                </span>
                <div className="export-copy">
                  <div className="export-title">
                    加密备份
                    <span className="export-badge">推荐</span>
                  </div>
                  <p className="export-desc">
                    打包全部账号、字段明文、标签与静态住宅线路，用你设置的口令经 scrypt 派生密钥后 AES-256-GCM 加密，文件里没有任何明文。
                    口令不会保存在任何地方，忘记口令就无法恢复。
                  </p>
                </div>
              </div>
              <div className="form-grid">
                <div>
                  <label className="lbl" htmlFor="exp-pass">
                    备份口令（至少 8 位）
                  </label>
                  <input
                    id="exp-pass"
                    type="password"
                    className="input"
                    value={expPass}
                    onChange={(event) => setExpPass(event.target.value)}
                    placeholder="例如一句好记的长短语"
                    autoComplete="new-password"
                  />
                </div>
                <div>
                  <label className="lbl" htmlFor="exp-pass2">
                    再输一遍
                  </label>
                  <input
                    id="exp-pass2"
                    type="password"
                    className="input"
                    value={expPass2}
                    onChange={(event) => setExpPass2(event.target.value)}
                    placeholder="确认口令"
                    autoComplete="new-password"
                  />
                </div>
              </div>
              {backupExportError ? <div className="form-error">{backupExportError}</div> : null}
              <div className="export-foot">
                <span className="dim export-foot-note">文件名形如 keynest-backup-日期-时间.knbackup</span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void exportBackup()}
                  disabled={exportingBackup || !expPass || !expPass2}
                >
                  <Icon name="download" size={14} />
                  {exportingBackup ? "加密打包中…" : "导出加密备份"}
                </button>
              </div>
            </section>

            <section className="export-block export-block-plain">
              <div className="export-head">
                <span className="export-ico export-ico-warn">
                  <Icon name="download" size={15} />
                </span>
                <div className="export-copy">
                  <div className="export-title">明文 CSV</div>
                  <p className="export-desc">
                    导出未加密的表格文件，拿到文件的人可以直接看到密码与密钥。适合迁移到 Chrome / Edge 或做表格整理，
                    日常备份请用上面的加密备份。导出前需要再输一次当前登录密码。
                  </p>
                </div>
              </div>
              <div className="form-grid">
                <div>
                  <label className="lbl" htmlFor="csv-flavor">
                    格式
                  </label>
                  <select
                    id="csv-flavor"
                    className="select"
                    value={csvFlavor}
                    onChange={(event) => setCsvFlavor(event.target.value as "keynest" | "chrome")}
                  >
                    <option value="keynest">Keynest CSV（保留分类、标签与全部字段列）</option>
                    <option value="chrome">Chrome / Edge 密码 CSV（name,url,username,password,note）</option>
                  </select>
                </div>
                <div>
                  <label className="lbl" htmlFor="csv-pass">
                    当前登录密码
                  </label>
                  <input
                    id="csv-pass"
                    type="password"
                    className="input"
                    value={csvPassword}
                    onChange={(event) => setCsvPassword(event.target.value)}
                    placeholder="验证身份后导出"
                    autoComplete="current-password"
                  />
                </div>
              </div>
              {csvExportError ? <div className="form-error">{csvExportError}</div> : null}
              <div className="export-foot">
                <span className="dim export-foot-note">明文导出会写入审计（backup.export）</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void exportCsv()}
                  disabled={exportingCsv || !csvPassword}
                >
                  <Icon name="download" size={14} />
                  {exportingCsv ? "导出中…" : "导出明文 CSV"}
                </button>
              </div>
            </section>

            <section className="export-block export-block-auto">
              <div className="export-head">
                <span className="export-ico">
                  <Icon name="clock" size={15} />
                </span>
                <div className="export-copy">
                  <div className="export-title">
                    定时自动备份
                    <span className="export-badge export-badge-quiet">计划任务</span>
                  </div>
                  <p className="export-desc">
                    把同一套加密备份交给计划任务：脚本读取当前空间的数据，用环境变量里的口令经 scrypt + AES-256-GCM
                    加密后写进 <span className="mono">backups/</span>，并按保留份数清理旧文件；每次执行都会记一条{" "}
                    <span className="mono">backup.auto</span> 审计。
                  </p>
                </div>
              </div>
              <div className="auto-backup-cmd">
                <code>BACKUP_PASSPHRASE=&quot;你的备份口令&quot; npm run backup:auto -- --keep 14</code>
              </div>
              <div className="auto-backup-notes">
                <span>
                  可选参数：<span className="mono">--dir backups</span> · <span className="mono">--project 空间名</span> ·{" "}
                  <span className="mono">--keep 14</span>
                </span>
                <span>Linux / macOS 写进 crontab，Windows 用任务计划程序，每天定时跑一次即可。</span>
              </div>
            </section>

            {lastExport ? (
              <div className="transfer-result" role="status">
                <span className="transfer-result-ico">
                  <Icon name="check" size={15} />
                </span>
                <div className="transfer-result-copy">
                  <strong>导出完成</strong>
                  <span>{lastExport}</span>
                </div>
              </div>
            ) : null}

            <div className="transfer-hint">
              需要恢复备份？切到「导入 / 恢复」标签，选择 <span className="mono">.knbackup</span> 文件并输入当时的备份口令即可。
            </div>
          </div>
        )}
      </div>
    </div>
  );
}