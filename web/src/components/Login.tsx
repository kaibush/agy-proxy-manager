import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Terminal } from "lucide-react";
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
    <main className="login-page">
      <div className="login-box">
        <div className="login-brand">
          <Logo />
          <span>AGY Proxy Manager</span>
        </div>

        <div className="login-card">
          <h1>
            {initialized === false
              ? t("初始化管理员", "Create administrator")
              : t("管理员登录", "Sign in")}
          </h1>
          <p className="login-desc">
            {initialized === false
              ? t(
                  "首次使用请创建管理员账号，并粘贴本机初始化令牌验证服务归属。",
                  "Create your administrator account and verify ownership with the local token.",
                )
              : t(
                  "输入管理员凭据以访问节点、多账号出口与任务设置。",
                  "Enter administrator credentials to manage nodes, endpoints, and tasks.",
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
                <Loader2 className="spin" size={18} />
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
                      : t("至少 12 位字符", "At least 12 characters")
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
                {loading && <Loader2 className="spin" size={15} />}
                {initialized
                  ? t("进入控制台", "Open dashboard")
                  : t("创建管理员并登录", "Create account and sign in")}
              </button>
            </form>
          )}

          {initialized === false && (
            <div className="token-hint">
              <Terminal size={14} />
              <div>
                <span>
                  {t(
                    "在运行管理器的终端执行以下命令获取令牌：",
                    "Run in the service terminal to print the token:",
                  )}
                </span>
                <code className="mono">agy-proxy token</code>
              </div>
            </div>
          )}
        </div>

        <p className="login-foot">
          {t(
            "本机独立代理入口 · 不修改系统代理或 TUN",
            "Local isolated proxy · System proxy & TUN untouched",
          )}
        </p>
      </div>
    </main>
  );
}
