import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, ShieldCheck, Terminal } from "lucide-react";
import { api, post, ApiError } from "../api";
import { type Translator } from "../context";
import { Logo } from "./ui";

export function Login({ t, onLogin }: { t: Translator; onLogin: () => void }) {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadStatus() {
    try {
      const status = await api<{ initialized: boolean }>("/auth/status");
      setInitialized(status.initialized);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function login(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!initialized && password !== confirmation) {
      setError(t("两次输入的密码不一致", "Passwords do not match"));
      return;
    }
    setLoading(true);
    try {
      await post(initialized ? "/login" : "/auth/setup", {
        username,
        password,
        ...(!initialized ? { token } : {}),
      });
      setPassword("");
      setConfirmation("");
      setToken("");
      onLogin();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const status = await api<{ initialized: boolean }>(
          "/auth/status",
        ).catch(() => null);
        if (status) setInitialized(status.initialized);
      }
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-stage">
      <aside className="auth-showcase" aria-hidden="true">
        <div className="showcase-glow" />
        <div className="showcase-top">
          <div className="showcase-brand">
            <Logo />
            <span>AGY Proxy</span>
          </div>
          <span className="showcase-pill">
            <span className="pulse-dot live" />
            Local Gateway
          </span>
        </div>

        <div className="showcase-hero">
          <h2>
            {t(
              "干净独立的代理出口，\n每个节点都经实测验证。",
              "Isolated local exits,\nverified with real traffic.",
            )}
          </h2>
          <p>
            {t(
              "只为指定应用提供独立的 HTTP 与 SOCKS5 入口，自动过滤地区受限节点，完全不修改系统代理或 TUN 路由。",
              "Dedicated local HTTP & SOCKS5 gateway for selected apps. Automatically filters restricted nodes without touching system proxy or TUN.",
            )}
          </p>
        </div>

        <div className="showcase-chips">
          <div className="showcase-chip">
            <strong>{t("端口隔离", "Port isolated")}</strong>
            <span>{t("仅暴露本地代理端口", "Local HTTP & SOCKS5")}</span>
          </div>
          <div className="showcase-chip">
            <strong>{t("真实请求验证", "Real verification")}</strong>
            <span>{t("并发沙箱实测可用性", "Isolated concurrent probes")}</span>
          </div>
          <div className="showcase-chip">
            <strong>{t("零系统入侵", "Zero mutation")}</strong>
            <span>{t("不改系统代理与 TUN", "No system proxy changes")}</span>
          </div>
        </div>
      </aside>

      <main className="auth-console">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <Logo />
            <span>AGY Proxy Manager</span>
          </div>

          <h1>
            {initialized === false
              ? t("初始化管理员", "Create administrator")
              : t("管理员登录", "Administrator login")}
          </h1>
          <p className="auth-lead">
            {initialized === false
              ? t(
                  "首次使用，请创建管理员账号和密码。初始化令牌用于验证你拥有这台服务。",
                  "Create your administrator account. The initialization token proves you own this service.",
                )
              : t(
                  "登录以管理订阅、验证节点和代理设置。",
                  "Sign in to manage subscriptions, nodes and proxy settings.",
                )}
          </p>

          {initialized === null ? (
            <div className="auth-loading">
              {error ? (
                <>
                  <div className="inline-error" role="alert">
                    {error}
                  </div>
                  <button className="button" onClick={loadStatus}>
                    {t("重试", "Retry")}
                  </button>
                </>
              ) : (
                <Loader2 className="spin" size={20} />
              )}
            </div>
          ) : (
            <form className="auth-form" onSubmit={login}>
              <label className="field">
                <span>{t("管理员账号", "Username")}</span>
                <input
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={64}
                  pattern="[A-Za-z0-9_.-]+"
                  placeholder={t(
                    "3–64 位字母、数字或 . _ -",
                    "3–64 letters, numbers or . _ -",
                  )}
                />
              </label>
              <label className="field">
                <span>{t("登录密码", "Password")}</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={
                    initialized ? "current-password" : "new-password"
                  }
                  required
                  minLength={initialized ? undefined : 12}
                  maxLength={72}
                  placeholder={
                    initialized
                      ? t("输入登录密码", "Enter password")
                      : t(
                          "至少 12 位，建议使用随机密码",
                          "At least 12 characters; use a random password",
                        )
                  }
                />
              </label>
              {!initialized && (
                <>
                  <label className="field">
                    <span>{t("确认密码", "Confirm password")}</span>
                    <input
                      type="password"
                      value={confirmation}
                      onChange={(e) => setConfirmation(e.target.value)}
                      autoComplete="new-password"
                      required
                      maxLength={72}
                    />
                  </label>
                  <label className="field">
                    <span>{t("初始化令牌", "Initialization token")}</span>
                    <input
                      type="password"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      autoComplete="off"
                      required
                      placeholder={t(
                        "粘贴本机初始化令牌",
                        "Paste the local initialization token",
                      )}
                    />
                  </label>
                </>
              )}
              {error && (
                <div className="inline-error" role="alert">
                  {error}
                </div>
              )}
              <button className="button primary full" disabled={loading}>
                {loading ? (
                  <Loader2 className="spin" size={16} />
                ) : (
                  <ArrowRight size={16} />
                )}
                {initialized
                  ? t("进入控制台", "Open dashboard")
                  : t("创建管理员并登录", "Create account and sign in")}
              </button>
            </form>
          )}

          {initialized === false && (
            <div className="token-hint">
              <Terminal size={15} />
              <div>
                <span>
                  {t(
                    "在运行管理器的终端获取初始化令牌",
                    "Get the initialization token in the service terminal",
                  )}
                </span>
                <code className="mono">agy-proxy token</code>
              </div>
            </div>
          )}

          <div className="auth-footnote">
            <ShieldCheck size={14} />
            <span>
              {t(
                "密码加密存储 · 登录限流保护",
                "Hashed passwords · Login rate limiting",
              )}
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
