import { CheckCircle2, LogOut, Menu, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  apiURL,
  post,
  type Job,
  type ProxyNode,
  type ProxyStatus,
  type Settings,
  type Source,
} from "../api";
import {
  type Lang,
  type Translator,
  type Context,
  AppContext,
  active,
} from "../context";
import { Logo } from "../components/ui";
import { Dashboard } from "../pages/Dashboard";
import { Nodes } from "../pages/Nodes";
import { Sources } from "../pages/Sources";
import { ImportModal } from "../pages/ImportModal";
import { Tasks } from "../pages/Tasks";
import { Profiles } from "../pages/Profiles";
import { SettingsPage } from "../pages/SettingsPage";

export function Shell({
  t,
  lang,
  setLang,
  dark,
  setDark,
  logout,
}: {
  t: Translator;
  lang: Lang;
  setLang: (lang: Lang) => void;
  dark: boolean;
  setDark: (value: boolean) => void;
  logout: () => void;
}) {
  const query = useQueryClient();
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [mobile, setMobile] = useState(false);

  const status = useQuery({
    queryKey: ["status"],
    queryFn: () => api<ProxyStatus>("/status"),
    refetchInterval: 5000,
  });
  const nodes = useQuery({
    queryKey: ["nodes"],
    queryFn: () => api<ProxyNode[]>("/nodes"),
  });
  const sources = useQuery({
    queryKey: ["sources"],
    queryFn: () => api<Source[]>("/sources"),
  });
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api<Job[]>("/jobs"),
    refetchInterval: 3000,
  });
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<Settings>("/settings"),
  });

  useEffect(() => {
    const events = new EventSource(apiURL("/events"));
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => query.invalidateQueries(), 200);
    };
    events.addEventListener("changed", refresh);
    return () => {
      clearTimeout(timer);
      events.close();
    };
  }, [query]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timeout);
  }, [toast]);

  async function act(fn: () => Promise<unknown>, message?: string) {
    setBusy(true);
    try {
      await fn();
      await query.invalidateQueries();
      if (message) setToast({ message, error: false });
      return true;
    } catch (e) {
      setToast({ message: (e as Error).message, error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const submit = (
    type: Job["type"],
    ids?: string[],
    model?: string,
    concurrency?: number,
    sourceId?: number,
  ) =>
    act(
      () =>
        post("/jobs", {
          type,
          ids: ids || [],
          source_id: sourceId || 0,
          model: model || "",
          concurrency: concurrency || settings.data?.jobs || 4,
        }),
      t(
        "任务已加入队列，可在任务页面查看进度",
        "Task queued. View progress in Tasks.",
      ),
    );

  const nav = [
    ["/dashboard", t("总览", "Overview")],
    ["/nodes", t("代理节点", "Proxy nodes")],
    ["/sources", t("订阅管理", "Subscriptions")],
    ["/jobs", t("测试任务", "Tasks")],
    ["/profiles", t("AGY 账号", "AGY accounts")],
    ["/settings", t("设置", "Settings")],
  ] as const;

  const activeJobCount = (jobs.data || []).filter(active).length;

  const value: Context = {
    t,
    lang,
    status: status.data,
    nodes: nodes.data || [],
    sources: sources.data || [],
    jobs: jobs.data || [],
    settings: settings.data,
    act,
    busy,
    submit,
    openImport: () => setShowImport(true),
  };

  const bindHost = settings.data?.proxy_bind || "127.0.0.1";
  const proxyPort = status.data?.port || settings.data?.port || 7900;

  return (
    <AppContext.Provider value={value}>
      <div className={`app-shell ${mobile ? "mobile-open" : ""}`}>
        <header className="top-nav-shell">
          <div className="top-nav-inner">
            <div className="top-nav-left">
              <button
                className="icon-button mobile-only"
                onClick={() => setMobile(true)}
                aria-label="Open navigation"
              >
                <Menu size={18} />
              </button>

              <NavLink
                to="/dashboard"
                className="brand-link"
                aria-hidden="true"
                tabIndex={-1}
              >
                <Logo />
                <strong>AGY Proxy</strong>
                <span className="version-tag mono">
                  {value.status?.version || "0.3.0"}
                </span>
              </NavLink>

              <aside className="sidebar">
                <div className="drawer-head mobile-only">
                  <div className="drawer-brand">
                    <Logo />
                    <strong>AGY Proxy</strong>
                  </div>
                  <button
                    className="icon-button"
                    onClick={() => setMobile(false)}
                    aria-label="Close navigation"
                  >
                    <X size={18} />
                  </button>
                </div>

                <nav className="primary-tabs">
                  {nav.map(([path, label]) => (
                    <NavLink
                      key={path}
                      to={path}
                      onClick={() => setMobile(false)}
                    >
                      <span>{label}</span>
                      {path === "/jobs" && activeJobCount > 0 && (
                        <span className="nav-count mono" aria-hidden="true">
                          {activeJobCount}
                        </span>
                      )}
                    </NavLink>
                  ))}
                </nav>

                <div className="drawer-foot mobile-only">
                  <span className="mono">
                    {bindHost}:{proxyPort}
                  </span>
                </div>
              </aside>
              {mobile && (
                <div
                  className="sidebar-overlay"
                  onClick={() => setMobile(false)}
                />
              )}
            </div>

            <div className="top-nav-right">
              <span
                className={`gateway-status ${value.status?.running ? "online" : ""}`}
              >
                <span
                  className={`status-dot ${value.status?.running ? "live" : ""}`}
                />
                <span>
                  {value.status?.running
                    ? t("代理运行中", "Proxy online")
                    : t("代理已停止", "Proxy offline")}
                </span>
                <code className="mono status-port">
                  {bindHost}:{proxyPort}
                </code>
              </span>

              <div className="top-tools">
                <button
                  className="lang-btn"
                  onClick={() => setLang(lang === "zh" ? "en" : "zh")}
                >
                  {lang === "zh" ? "EN" : "中文"}
                </button>
                <button
                  className="icon-button"
                  onClick={() => setDark(!dark)}
                  aria-label={t("切换主题", "Change theme")}
                >
                  {dark ? <Sun size={15} /> : <Moon size={15} />}
                </button>
                <button
                  className="icon-button"
                  title={t("退出", "Sign out")}
                  aria-label={t("退出", "Sign out")}
                  onClick={() =>
                    act(async () => {
                      await post("/logout");
                      query.clear();
                      logout();
                    })
                  }
                >
                  <LogOut size={15} />
                </button>
              </div>
            </div>
          </div>
        </header>

        <main className="main-container">
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/nodes" element={<Nodes />} />
            <Route path="/sources" element={<Sources />} />
            <Route path="/jobs" element={<Tasks />} />
            <Route path="/profiles" element={<Profiles />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>

          <footer className="page-footer">
            <span>AGY Proxy Manager</span>
            <span>
              {t(
                "本机独立多端口入口 · 不修改系统代理或 TUN",
                "Local multi-port endpoints · System proxy & TUN untouched",
              )}
            </span>
          </footer>
        </main>
      </div>

      {showImport && <ImportModal onClose={() => setShowImport(false)} />}

      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} role="alert">
          <span className="toast-icon">
            {toast.error ? <X size={15} /> : <CheckCircle2 size={15} />}
          </span>
          <span className="toast-msg">{toast.message}</span>
          <button
            className="icon-button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
