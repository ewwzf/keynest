"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Status = { email: string; totpEnabled: boolean };
type Setup = { secret: string; displaySecret: string; uri: string };

export default function SettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/account/security");
    if (response.ok) setStatus((await response.json()) as Status);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setNotice("已复制到剪贴板");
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
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? "验证失败");
        return;
      }
      setSetup(null);
      setCode("");
      setNotice("两步验证已启用");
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
      setNotice("两步验证已关闭");
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-shell">
      <div className="settings-head">
        <Link href="/accounts" className="btn btn-ghost btn-sm">
          ← 返回保险箱
        </Link>
        <span className="dim" style={{ fontSize: 12 }}>
          {status?.email ?? ""}
        </span>
      </div>

      <h1 className="settings-title">设置</h1>
      <p className="settings-sub">登录安全与账号行为。所有改动都会写审计。</p>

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
              <li>输入 App 里显示的 6 位码，确认后才会真正启用。</li>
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
              换手机或重新绑定：先在这里关闭，再重新走一遍启用流程。还没有恢复码，丢了验证器只能直接改库清理
              <code> totp_secret_cipher</code>。
            </p>
          </div>
        ) : null}

        {status?.totpEnabled ? (
          <details className="disable-block">
            <summary className="panel-sub-title">关闭 / 重新绑定两步验证</summary>
            <p className="muted" style={{ fontSize: 12.5, margin: "4px 0 12px" }}>
              需要当前密码 + 当前验证码，两道一起过才会关闭。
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

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-title">还没做</div>
        <ul className="todo-list">
          <li>一次性恢复码（丢了手机目前只能改库关闭）</li>
          <li>多设备会话管理、强制下线</li>
          <li>登录异常提醒（异地 / 新 UA）</li>
        </ul>
      </section>
    </div>
  );
}