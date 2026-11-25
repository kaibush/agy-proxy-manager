import { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  Loader2,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";
import { api, post, type Settings } from "../api";
import { useApp } from "../context";
import { PageTitle } from "../components/ui";

export function SettingsPage() {
  const { t, settings, status, act, busy } = useApp();
  const [form, setForm] = useState<Settings | null>(settings || null);
  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);
  const field = (key: keyof Settings, value: string | number) =>
    setForm((old) => (old ? { ...old, [key]: value } : old));
  if (!form)
    return (
      <div className="empty">
        <Loader2 className="spin" />
      </div>
    );
  async function save(e: FormEvent) {
    e.preventDefault();
    await act(
      async () => {
        const wasRunning = status?.running;
        if (wasRunning) await post("/proxy/stop");
        try {
          await api("/settings", { method: "PUT", body: JSON.stringify(form) });
          if (wasRunning) await post("/proxy/start");
        } catch (error) {
          if (wasRunning) await post("/proxy/start").catch(() => {});
          throw error;
        }
      },
      t("设置已保存并应用", "Settings saved and applied"),
    );
  }
  return (
    <>
      <PageTitle
        title={t("设置", "Settings")}
        description={t(
          "配置可执行文件、模型和代理入口。所有设置都独立保存。",
          "Configure executables, the model and local proxy endpoints. Settings are saved independently.",
        )}
      />
      <form className="settings-form" onSubmit={save}>
        <section className="panel settings-section">
          <div className="settings-section-title">
            <span className="stat-icon blue">
              <Terminal size={21} />
            </span>
            <div>
              <h2>{t("运行环境", "Runtime")}</h2>
              <p>
                {t(
                  "使用你自己安装并已登录的 AGY。",
                  "Use your own installed, authenticated AGY CLI.",
                )}
              </p>
            </div>
          </div>
          <div className="form-grid">
            <label>
              {t("Mihomo 可执行文件", "Mihomo executable")}
              <input
                value={form.core}
                onChange={(e) => field("core", e.target.value)}
                required
                placeholder="mihomo"
              />
            </label>
            <label>
              {t("AGY 可执行文件", "AGY executable")}
              <input
                value={form.agy}
                onChange={(e) => field("agy", e.target.value)}
                required
                placeholder="agy"
              />
            </label>
            <label className="wide">
              {t("默认模型 ID", "Default model ID")}
              <input
                value={form.model}
                onChange={(e) => field("model", e.target.value)}
                placeholder="YOUR_MODEL_ID"
              />
              <small>
                {t(
                  "可通过 agy models 查询账号可用的模型。",
                  "Use agy models to list models available to your account.",
                )}
              </small>
            </label>
          </div>
        </section>
        <section className="panel settings-section">
          <div className="settings-section-title">
            <span className="stat-icon green">
              <Radio size={21} />
            </span>
            <div>
              <h2>{t("代理入口", "Proxy endpoints")}</h2>
              <p>
                {t(
                  "为指定应用提供 HTTP 和 SOCKS 代理。",
                  "Provide HTTP and SOCKS proxy endpoints for selected apps.",
                )}
              </p>
            </div>
          </div>
          <div className="form-grid">
            <label>
              {t("代理端口", "Proxy port")}
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => field("port", Number(e.target.value))}
                required
              />
            </label>
            <label>
              {t("控制端口", "Controller port")}
              <input
                type="number"
                min={1}
                max={65535}
                value={form.controller_port}
                onChange={(e) =>
                  field("controller_port", Number(e.target.value))
                }
                required
              />
            </label>
            <label className="wide">
              {t("代理监听地址", "Proxy bind address")}
              <input
                value={form.proxy_bind}
                onChange={(e) => field("proxy_bind", e.target.value)}
                required
              />
              <small>
                {t(
                  "本机使用 127.0.0.1；容器内可使用 0.0.0.0，通过宿主机端口发布限制访问。",
                  "Use 127.0.0.1 locally. Containers may use 0.0.0.0 with restricted host port publishing.",
                )}
              </small>
            </label>
          </div>
        </section>
        <section className="panel settings-section">
          <div className="settings-section-title">
            <span className="stat-icon purple">
              <SlidersHorizontal size={21} />
            </span>
            <div>
              <h2>{t("测试偏好", "Test preferences")}</h2>
              <p>
                {t(
                  "在验证速度和连接稳定性之间选择合适的配置。",
                  "Choose the right balance of verification speed and connection stability.",
                )}
              </p>
            </div>
          </div>
          <div className="form-grid">
            <label>
              {t("默认并发数", "Default concurrency")}
              <select
                value={form.jobs}
                onChange={(e) => field("jobs", Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              {t("单次请求超时（秒）", "Request timeout (seconds)")}
              <input
                type="number"
                min={1}
                max={300}
                value={form.timeout}
                onChange={(e) => field("timeout", Number(e.target.value))}
                required
              />
            </label>
            <label className="wide">
              {t("测速 URL", "Latency URL")}
              <input
                type="url"
                value={form.probe_url}
                onChange={(e) => field("probe_url", e.target.value)}
                required
              />
            </label>
          </div>
        </section>
        <div className="settings-actions">
          <span>
            <ShieldCheck size={16} />
            {t("不修改系统代理或 TUN", "No changes to system proxy or TUN")}
          </span>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <Loader2 className="spin" size={17} />
            ) : (
              <Check size={17} />
            )}{" "}
            {t("保存并应用", "Save and apply")}
          </button>
        </div>
      </form>
    </>
  );
}
