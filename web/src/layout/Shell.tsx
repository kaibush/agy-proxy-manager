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
  Activity,
  CheckCircle2,
  ChevronRight,
  Globe2,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings2,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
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
  ) =>
    act(
      () =>
        post("/jobs", {
          type,
          ids: ids || [],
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
    ["/settings", Settings2, t("设置", "Settings")],
  ] as const;
  const current = nav.find((n) => location.pathname.startsWith(n[0]));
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
  return (
    <AppContext.Provider value={value}>
      <div className={`app-shell ${mobile ? "mobile-open" : ""}`}>
        <aside className="sidebar">
          <div className="brand">
            <Logo />
            <div>
              <strong>
                AGY <span>Proxy</span>
              </strong>
              <small>MANAGER</small>
            </div>
            <button
              className="icon-button mobile-only"
              onClick={() => setMobile(false)}
              aria-label="Close navigation"
            >
              <X size={19} />
            </button>
          </div>
          <span className="nav-label">{t("工作空间", "WORKSPACE")}</span>
          <nav>
            {nav.map(([path, Icon, label]) => (
              <NavLink key={path} to={path} onClick={() => setMobile(false)}>
                <Icon size={19} />
                {label}
                {path === "/jobs" && value.jobs.some(active) && (
                  <span className="nav-count">
                    {value.jobs.filter(active).length}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="isolation-note">
              <ShieldCheck size={20} />
              <strong>{t("独立代理，安心运行", "Isolated by design")}</strong>
              <p>
                {t(
                  "只代理指定应用\n保留其他服务的直连出口",
                  "Proxy selected applications.\nKeep other services direct.",
                )}
              </p>
            </div>
            <div className="sidebar-version">
              <span className="online-dot" /> AGY Proxy Manager{" "}
              <span>v{value.status?.version || "0.3.0"}</span>
            </div>
          </div>
        </aside>
        {mobile && (
          <div className="sidebar-overlay" onClick={() => setMobile(false)} />
        )}
        <div className="workspace">
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="icon-button mobile-only"
                onClick={() => setMobile(true)}
                aria-label="Open navigation"
              >
                <Menu size={20} />
              </button>
              <span>Workspace</span>
              <ChevronRight size={14} />
              <strong>{current?.[2] || t("总览", "Overview")}</strong>
            </div>
            <div className="topbar-actions">
              <span
                className={`connection-pill ${value.status?.running ? "connected" : ""}`}
              >
                <span className="online-dot" />
                {value.status?.running
                  ? t("代理运行中", "Proxy online")
                  : t("代理已停止", "Proxy offline")}
              </span>
              <button
                className="button subtle language"
                onClick={() => setLang(lang === "zh" ? "en" : "zh")}
              >
                {lang === "zh" ? "EN" : "中文"}
              </button>
              <button
                className="icon-button"
                onClick={() => setDark(!dark)}
                aria-label={t("切换主题", "Change theme")}
              >
                {dark ? <Sun size={19} /> : <Moon size={19} />}
              </button>
              <button
                className="icon-button"
                title={t("退出", "Sign out")}
                onClick={() =>
                  act(async () => {
                    await post("/logout");
                    query.clear();
                    logout();
                  })
                }
              >
                <LogOut size={19} />
              </button>
            </div>
          </header>
          <main className="main-content">
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/nodes" element={<Nodes />} />
              <Route path="/sources" element={<Sources />} />
              <Route path="/jobs" element={<Tasks />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
            <footer className="page-footer">
              <span>AGY Proxy Manager</span>
              <span>
                {t(
                  "更可靠的出口，更专注的工作。",
                  "A reliable exit. Room to focus.",
                )}
              </span>
            </footer>
          </main>
        </div>
      </div>
      {showImport && <ImportModal onClose={() => setShowImport(false)} />}{" "}
      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} role="alert">
          {toast.error ? <X size={19} /> : <CheckCircle2 size={19} />}
          <span>{toast.message}</span>
          <button
            className="icon-button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
