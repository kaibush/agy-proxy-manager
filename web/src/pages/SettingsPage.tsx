import { Slots } from "./Slots";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Loader2, ShieldCheck } from "lucide-react";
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
      <div className="empty-state">
        <Loader2 className="spin" size={20} />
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
          "配置可执行文件、默认验证模型与本地代理监听参数。",
          "Configure executables, default verification model, and local proxy listener.",
        )}
      />

      <Slots />
      <form className="config-card" onSubmit={save}>
        <section className="config-group">
          <div className="config-aside">
            <h2>{t("运行环境", "Runtime")}</h2>
            <p>
              {t(
                "调用本机已安装并完成认证的 Mihomo 内核与 AGY CLI。",
                "Uses your locally installed Mihomo core and authenticated AGY CLI.",
              )}
            </p>
          </div>

          <div className="config-fields">
            <label className="field">
              <span>{t("Mihomo 可执行文件", "Mihomo executable")}</span>
              <input
                className="mono"
                value={form.core}
                onChange={(e) => field("core", e.target.value)}
                required
                placeholder="mihomo"
              />
            </label>
            <label className="field">
              <span>{t("AGY 可执行文件", "AGY executable")}</span>
              <input
                className="mono"
                value={form.agy}
                onChange={(e) => field("agy", e.target.value)}
                required
                placeholder="agy"
              />
            </label>
            <label className="field span-2">
              <span>{t("默认模型 ID", "Default model ID")}</span>
              <input
                className="mono"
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

        <section className="config-group">
          <div className="config-aside">
            <h2>{t("代理入口", "Proxy endpoints")}</h2>
            <p>
              {t(
                "为指定应用提供独立的 HTTP 与 SOCKS5 混合端口。",
                "Provides an isolated mixed HTTP/SOCKS5 listener for target apps.",
              )}
            </p>
          </div>

          <div className="config-fields">
            <label className="field">
              <span>{t("代理端口", "Proxy port")}</span>
              <input
                className="mono"
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => field("port", Number(e.target.value))}
                required
              />
            </label>
            <label className="field">
              <span>{t("控制端口", "Controller port")}</span>
              <input
                className="mono"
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
            <label className="field span-2">
              <span>{t("代理监听地址", "Proxy bind address")}</span>
              <input
                className="mono"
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

        <section className="config-group">
          <div className="config-aside">
            <h2>{t("测试偏好", "Test preferences")}</h2>
            <p>
              {t(
                "调整验证并发度、超时阈值与延迟探测目标地址。",
                "Tune worker concurrency, per-request timeout, and latency probe target.",
              )}
            </p>
          </div>

          <div className="config-fields">
            <label className="field">
              <span>{t("默认并发数", "Default concurrency")}</span>
              <select
                className="mono"
                value={form.jobs}
                onChange={(e) => field("jobs", Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>
                {t("单次请求超时（秒）", "Request timeout (seconds)")}
              </span>
              <input
                className="mono"
                type="number"
                min={1}
                max={300}
                value={form.timeout}
                onChange={(e) => field("timeout", Number(e.target.value))}
                required
              />
            </label>
            <label className="field span-2">
              <span>{t("测速 URL", "Latency URL")}</span>
              <input
                className="mono"
                type="url"
                value={form.probe_url}
                onChange={(e) => field("probe_url", e.target.value)}
                required
              />
            </label>
          </div>
        </section>

        <div className="config-submit-bar">
          <span className="config-hint">
            <ShieldCheck size={15} />
            {t("不修改系统代理或 TUN", "No changes to system proxy or TUN")}
          </span>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <Loader2 className="spin" size={15} />
            ) : (
              <Check size={15} />
            )}
            {t("保存并应用", "Save and apply")}
          </button>
        </div>
      </form>
    </>
  );
}
