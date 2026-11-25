import {
  Activity,
  CheckCircle2,
  Globe2,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings2,
  Sparkles,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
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
  const location = useLocation();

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
    ["/dashboard", LayoutDashboard, t("总览", "Overview")],
    ["/nodes", Globe2, t("代理节点", "Proxy nodes")],
    ["/sources", Layers3, t("订阅管理", "Subscriptions")],
    ["/jobs", Activity, t("测试任务", "Tasks")],
    ["/profiles", Users, t("AGY 账号", "AGY accounts")],
    ["/settings", Settings2, t("设置", "Settings")],
  ] as const;

  const current = nav.find((n) => location.pathname.startsWith(n[0]));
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
      <div className="aurora-canvas" aria-hidden="true">
        <span className="aurora-orb orb-1" />
        <span className="aurora-orb orb-2" />
        <span className="aurora-orb orb-3" />
      </div>

      <div className={`app-shell ${mobile ? "mobile-open" : ""}`}>
        <aside className="sidebar">
          <div className="sidebar-brand">
            <Logo />
            <div className="brand-copy">
              <strong>AGY Proxy</strong>
              <small>
                <Sparkles size={10} aria-hidden="true" /> v
                {value.status?.version || "0.3.0"}
              </small>
            </div>
            <button
              className="icon-button mobile-only"
              onClick={() => setMobile(false)}
              aria-label="Close navigation"
            >
              <X size={18} />
            </button>
          </div>

          <div className="nav-group-label" aria-hidden="true">
            {t("控制台导航", "NAVIGATION")}
          </div>

          <nav className="side-nav">
            {nav.map(([path, Icon, label]) => (
              <NavLink key={path} to={path} onClick={() => setMobile(false)}>
                <span className="nav-icon-box" aria-hidden="true">
                  <Icon size={17} strokeWidth={1.9} />
                </span>
                <span className="nav-text">{label}</span>
                {path === "/jobs" && activeJobCount > 0 && (
                  <span className="nav-count mono" aria-hidden="true">
                    {activeJobCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="sidebar-footer">
            <div
              className={`gateway-pill ${value.status?.running ? "is-live" : ""}`}
            >
              <div className="gateway-head">
                <span className="gateway-title">
                  <span
                    className={`pulse-dot ${value.status?.running ? "live" : ""}`}
                  />
                  {value.status?.running
                    ? t("主代理入口在线", "Primary gateway online")
                    : t("主代理入口待命", "Primary gateway idle")}
                </span>
              </div>
              <div className="gateway-addr mono">
                {bindHost}:{proxyPort}
              </div>
              <p className="gateway-note">
                {t(
                  "独立多端口分流 · 零系统代理入侵",
                  "Multi-port routing · Zero system mutation",
                )}
              </p>
            </div>
          </div>
        </aside>

        {mobile && (
          <div className="sidebar-overlay" onClick={() => setMobile(false)} />
        )}

        <div className="workspace">
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="icon-button mobile-only"
                onClick={() => setMobile(true)}
                aria-label="Open navigation"
              >
                <Menu size={18} />
              </button>
              <div className="topbar-crumb">
                <span className="crumb-root" aria-hidden="true">
                  AGY Console
                </span>
                <span className="crumb-sep" aria-hidden="true">
                  /
                </span>
                <span className="topbar-title">
                  {current?.[2] || t("总览", "Overview")}
                </span>
              </div>
            </div>

            <div className="topbar-right">
              <span
                className={`status-pill ${value.status?.running ? "online" : ""}`}
              >
                <span
                  className={`pulse-dot ${value.status?.running ? "live" : ""}`}
                />
                <span>
                  {value.status?.running
                    ? t("代理运行中", "Proxy online")
                    : t("代理已停止", "Proxy offline")}
                </span>
                <code className="mono status-port">:{proxyPort}</code>
              </span>

              <div className="topbar-tools">
                <button
                  className="pill-toggle"
                  onClick={() => setLang(lang === "zh" ? "en" : "zh")}
                >
                  {lang === "zh" ? "EN" : "中文"}
                </button>
                <button
                  className="icon-button"
                  onClick={() => setDark(!dark)}
                  aria-label={t("切换主题", "Change theme")}
                >
                  {dark ? <Sun size={16} /> : <Moon size={16} />}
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
                  <LogOut size={16} />
                </button>
              </div>
            </div>
          </header>

          <main className="main-content">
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
                  "多账号独立出口 · 并发实测 · 零系统入侵",
                  "Multi-account isolated exits · Concurrent verification · Zero system mutation",
                )}
              </span>
            </footer>
          </main>
        </div>
      </div>

      {showImport && <ImportModal onClose={() => setShowImport(false)} />}

      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} role="alert">
          <span className="toast-icon">
            {toast.error ? <X size={16} /> : <CheckCircle2 size={16} />}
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
