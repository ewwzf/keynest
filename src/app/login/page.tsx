"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";

type Step = "password" | "totp";

const secondsLeft = () => 30 - (Math.floor(Date.now() / 1000) % 30);

const LoginForm = () => {
  const router = useRouter();
  const params = useSearchParams();
  const [step, setStep] = useState<Step>("password");
  const [challenge, setChallenge] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [remain, setRemain] = useState(secondsLeft);

  useEffect(() => {
    if (step !== "totp") return;
    const timer = window.setInterval(() => setRemain(secondsLeft()), 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  const finish = () => {
    const next = params.get("next");
    router.replace(next && next.startsWith("/") ? next : "/accounts");
    router.refresh();
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "登录失败");
        return;
      }
      const data = (await response.json()) as { totpRequired?: boolean; challenge?: string };
      if (data.totpRequired && data.challenge) {
        // 密码对了但不算登录：先拿 challenge 换二步验证
        setChallenge(data.challenge);
        setPassword("");
        setCode("");
        setStep("totp");
        return;
      }
      finish();
    } catch {
      setError("网络异常，请重试");
    } finally {
      setPending(false);
    }
  };

  const submitCode = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/totp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challenge, code })
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "验证失败");
        setCode("");
        return;
      }
      finish();
    } catch {
      setError("网络异常，请重试");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand" style={{ borderRight: 0, paddingRight: 0 }}>
          <span className="brand-mark">K</span>
          <div>
            <div className="brand-name">Keynest</div>
            <div className="brand-sub">vault</div>
          </div>
        </div>

        {step === "password" ? (
          <>
            <h1 className="auth-title">登录保险箱</h1>
            <p className="auth-sub">所有字段在本机加密后落库，查阅会留下审计记录。</p>

            <form onSubmit={submitPassword} style={{ display: "grid", gap: 12 }}>
              <div>
                <label className="lbl" htmlFor="email">
                  邮箱
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>
              <div>
                <label className="lbl" htmlFor="password">
                  主密码
                </label>
                <input
                  id="password"
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="至少 8 位"
                  required
                  minLength={8}
                />
              </div>

              {error ? <div className="auth-error">{error}</div> : null}

              <button className="btn btn-primary" type="submit" disabled={pending} style={{ height: 40, marginTop: 4 }}>
                {pending ? "验证中…" : "进入"}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="auth-title">两步验证</h1>
            <p className="auth-sub">
              打开认证器 App，输入当前 6 位验证码。密码已经通过，验证码对了才算登录。
            </p>

            <form onSubmit={submitCode} style={{ display: "grid", gap: 12 }}>
              <div>
                <label className="lbl" htmlFor="code">
                  验证码
                </label>
                <input
                  id="code"
                  className="input otp-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  autoFocus
                  required
                />
                <div className="otp-hint">
                  <span className={`otp-clock${remain <= 5 ? " warn" : ""}`}>{String(remain).padStart(2, "0")}s</span>
                  <span>后验证码刷新 · 连续错误会短暂锁定</span>
                </div>
              </div>

              {error ? <div className="auth-error">{error}</div> : null}

              <button className="btn btn-primary" type="submit" disabled={pending || code.length !== 6} style={{ height: 40 }}>
                {pending ? "验证中…" : "验证并进入"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setStep("password");
                  setChallenge("");
                  setCode("");
                  setError(null);
                }}
              >
                返回重新输入密码
              </button>
            </form>
          </>
        )}

        <div className="auth-foot">个人自用实例 · 不做公开注册</div>
      </div>
    </div>
  );
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}