"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

const LoginForm = () => {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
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
      const next = params.get("next");
      router.replace(next && next.startsWith("/") ? next : "/accounts");
      router.refresh();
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

        <h1 className="auth-title">登录保险箱</h1>
        <p className="auth-sub">所有字段在本机加密后落库，查阅会留下审计记录。</p>

        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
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