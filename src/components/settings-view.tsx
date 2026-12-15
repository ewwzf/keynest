"use client";

import { useCallback, useEffect, useState } from "react";

import { formatDateTime } from "@/lib/format";

import { Icon } from "./icons";

type Status = {
  email: string;
  totpEnabled: boolean;
  recoveryRemaining: number | null;
  recoveryUsedCount: number;
  recoveryLastUsedAt: string | null;
};
type Setup = { secret: string; displaySecret: string; uri: string };

export function SettingsView({ email }: { email: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 恢复码明文只在生成那一刻出现一次，之后库里只有哈希
  const [codes, setCodes] = useState<string[] | null>(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const [regenPassword, setRegenPassword] = useState("");
  const [regenCode, setRegenCode] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/account/security");
    if (response.ok) setStatus((await response.json()) as Status);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 从顶部提醒条点「重新生成」会带 #recovery 过来；恢复码区块要等状态加载完才渲染，这里补一次滚动
  useEffect(() => {
    if (!status) return;
    if (window.location.hash === "#recovery") {
      document.getElementById("recovery")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [status]);

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setNotice("已复制到剪贴板");
  };

  const copyCodes = async () => {
    if (!codes) return;
    await navigator.clipboard.writeText(codes.join("\n"));
    setCodesCopied(true);
    window.setTimeout(() => setCodesCopied(false), 2000);
  };

  const begin = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/account/security", { method: "POST" });
      const data = (await response.json().catch(() => null)) as (Setup & { error?: string }) | null;
      if (!response.ok || !data) {
        setError(data?.error ?? "无法开始启用流程");
        return;
      }
      setSetup(data);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/account/security", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code })
      });
      const data = (await response.json().catch(() => null)) as { error?: string; recoveryCodes?: string[] } | null;
      if (!response.ok) {
        setError(data?.error ?? "验证失败");
        return;
      }
      setSetup(null);
      setCode("");
      setNotice("两步验证已启用，下面这组恢复码只显示这一次");
      if (data?.recoveryCodes?.length) setCodes(data.recoveryCodes);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const recreate = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/account/security/recovery-codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: regenPassword, code: regenCode })
      });
      const data = (await response.json().catch(() => null)) as { error?: string; codes?: string[] } | null;
      if (!response.ok || !data?.codes) {
        setError(data?.error ?? "生成失败");
        return;
      }
      setRegenPassword("");
      setRegenCode("");
      setCodes(data.codes);
      setCodesCopied(false);
      setNotice("新的恢复码已生成，旧的已全部作废");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!window.confirm("关闭后登录只需要密码，确认继续？")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/account/security", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password, code })
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? "关闭失败");
        return;
      }
      setPassword("");
      setCode("");
      setCodes(null);
      setNotice("两步验证已关闭");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const remaining = status?.recoveryRemaining;

  return (
    <main className="main">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Keynest Vault · Security</div>
          <h1 className="page-title">设置与安全</h1>
          <p className="page-sub">
            登录安全与账号行为，所有改动都会写审计 · <span className="mono">{status?.email ?? email}</span>
          </p>
        </div>
      </header>

      <div className="stack">
        {notice ? <div className="toast-inline">{notice}</div> : null}
        {error ? <div className="auth-error">{error}</div> : null}

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="panel-title">两步验证（TOTP）</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                密码之后再要一次 6 位动态码，兼容 1Password、Authy、Google Authenticator。
              </div>
            </div>
            <span className={`status-pill ${status?.totpEnabled ? "on" : "off"}`}>
              {status ? (status.totpEnabled ? "已启用" : "未启用") : "读取中"}
            </span>
          </div>

          {status && !status.totpEnabled && !setup ? (
            <button className="btn btn-primary" onClick={begin} disabled={busy} style={{ marginTop: 16 }}>
              {busy ? "生成中…" : "启用两步验证"}
            </button>
          ) : null}

          {setup ? (
            <div className="setup-block">
              <ol className="setup-steps">
                <li>在认证器里选「手动输入密钥」，粘贴下面这串（或直接用 otpauth 链接导入）。</li>
                <li>输入 App 里显示的 6 位码，确认后才会真正启用，同时会给你 10 个一次性恢复码。</li>
              </ol>

              <div className="secret-box" onClick={() => void copy(setup.secret)} title="点击复制">
                {setup.displaySecret}
              </div>

              <div className="uri-row">
                <code className="uri-box">{setup.uri}</code>
                <button className="btn btn-sm" onClick={() => void copy(setup.uri)}>
                  复制链接
                </button>
              </div>

              <div className="setup-confirm">
                <input
                  className="input otp-input"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                />
                <button className="btn btn-primary" onClick={confirm} disabled={busy || code.length !== 6}>
                  {busy ? "校验中…" : "确认启用"}
                </button>
                <button className="btn btn-ghost" onClick={() => setSetup(null)} disabled={busy}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {status?.totpEnabled ? (
            <div className="enable-state">
              <div className="enable-state-row">
                <span className="dot-on" />
                <span>验证器已绑定，每次登录都会要一次动态码。</span>
              </div>
              <p className="enable-note">
                换手机或重新绑定：先在这里关闭，再重新走一遍启用流程。没有恢复码又丢了验证器，只能直接改库清理
                <code> totp_secret_cipher</code>。
              </p>
            </div>
          ) : null}

          {status?.totpEnabled ? (
            <div className="recovery-block" id="recovery">
              <div className="recovery-head">
                <div>
                  <div className="panel-sub-title">一次性恢复码</div>
                  <p className="muted recovery-desc">
                    丢了验证器时，每条恢复码可以顶一次 6 位验证码，用过即作废。
                  </p>
                </div>
                <span
                  className={`status-pill ${
                    remaining === null || remaining === undefined ? "off" : remaining > 2 ? "on" : "warn"
                  }`}
                >
                  {remaining === null || remaining === undefined
                    ? "未生成"
                    : remaining === 0
                      ? "已用完"
                      : `剩余 ${remaining} 个`}
                </span>
              </div>

              {status.recoveryUsedCount > 0 && status.recoveryLastUsedAt ? (
                <div className="recovery-used-note" role="status">
                  <Icon name="alert" size={14} />
                  <span>
                    恢复码自上次生成以来已使用 <strong>{status.recoveryUsedCount}</strong> 次，最近一次在{" "}
                    {formatDateTime(status.recoveryLastUsedAt)}。如果不是你本人操作，请立即重新生成。
                  </span>
                </div>
              ) : null}

              {codes ? (
                <div className="recovery-codes">
                  <div className="recovery-codes-note">
                    只显示这一次。关掉或刷新页面前，抄到纸上或存进离线密码本。
                  </div>
                  <div className="recovery-grid">
                    {codes.map((item) => (
                      <code className="recovery-code" key={item}>
                        {item}
                      </code>
                    ))}
                  </div>
                  <div className="recovery-actions">
                    <button className="btn btn-sm btn-primary" onClick={() => void copyCodes()}>
                      {codesCopied ? "已复制 ✓" : "复制全部"}
                    </button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setCodes(null)}>
                      我已保存，收起
                    </button>
                  </div>
                </div>
              ) : null}

              {!codes ? (
                <div className="recovery-regen">
                  <p className="muted recovery-desc">
                    {remaining === null || remaining === undefined
                      ? "还没有恢复码。生成后会一次性显示 10 个码，需要当前密码 + 当前验证码。"
                      : remaining === 0
                        ? "恢复码已经用完，建议重新生成一组。需要当前密码 + 当前验证码。"
                        : "重新生成会让现有的恢复码全部作废，需要当前密码 + 当前验证码。"}
                  </p>
                  <div className="form-grid">
                    <div>
                      <label className="lbl" htmlFor="regen-password">
                        当前密码
                      </label>
                      <input
                        id="regen-password"
                        className="input"
                        type="password"
                        value={regenPassword}
                        onChange={(event) => setRegenPassword(event.target.value)}
                        placeholder="••••••••"
                      />
                    </div>
                    <div>
                      <label className="lbl" htmlFor="regen-code">
                        当前验证码
                      </label>
                      <input
                        id="regen-code"
                        className="input otp-input"
                        inputMode="numeric"
                        maxLength={6}
                        value={regenCode}
                        onChange={(event) => setRegenCode(event.target.value.replace(/\D/g, ""))}
                        placeholder="000000"
                      />
                    </div>
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={recreate}
                    disabled={busy || !regenPassword || regenCode.length !== 6}
                    style={{ marginTop: 10 }}
                  >
                    {busy
                      ? "生成中…"
                      : remaining === null || remaining === undefined
                        ? "生成 10 个恢复码"
                        : "重新生成恢复码"}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {status?.totpEnabled ? (
            <details className="disable-block">
              <summary className="panel-sub-title">关闭 / 重新绑定两步验证</summary>
              <p className="muted" style={{ fontSize: 12.5, margin: "4px 0 12px" }}>
                需要当前密码 + 当前验证码，两道一起过才会关闭。关闭会一并清掉恢复码。
              </p>
              <div className="form-grid">
                <div>
                  <label className="lbl" htmlFor="disable-password">
                    当前密码
                  </label>
                  <input
                    id="disable-password"
                    className="input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <div>
                  <label className="lbl" htmlFor="disable-code">
                    验证码
                  </label>
                  <input
                    id="disable-code"
                    className="input otp-input"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                  />
                </div>
              </div>
              <button
                className="btn btn-danger"
                onClick={disable}
                disabled={busy || !password || code.length !== 6}
                style={{ marginTop: 12 }}
              >
                关闭两步验证
              </button>
            </details>
          ) : null}
        </section>
      </div>
    </main>
  );
}