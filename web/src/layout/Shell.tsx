import {
  Activity,
  CheckCircle2,
  Compass,
  Layers3,
  LogOut,
  Menu,
  Moon,
  Search,
  Server,
  Settings as SettingsIcon,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  apiURL,
  post,
  type Job,
  type ProbeResult,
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
import { CommandPalette } from "../components/CommandPalette";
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
  const navigate = useNavigate();
  const location = useLocation();
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [probingIds, setProbingIds] = useState<Set<string>>(() => new Set());
  const [flashedIds, setFlashedIds] = useState<Set<string>>(() => new Set());
  const [probeFailedIds, setProbeFailedIds] = useState<Set<string>>(
    () => new Set(),
  );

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
    const timeout = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!mobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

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

  const probeNode = useCallback(
    async (id: string): Promise<ProbeResult | null> => {
      let alreadyRunning = false;
      setProbingIds((prev) => {
        if (prev.has(id)) {
          alreadyRunning = true;
          return prev;
        }
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      if (alreadyRunning) return null;

      setProbeFailedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });

      try {
        const result = await post<ProbeResult>(
          `/nodes/${encodeURIComponent(id)}/probe`,
        );
        query.setQueryData<ProxyNode[]>(["nodes"], (old) =>
          old?.map((n) =>
            n.id === id
              ? {
                  ...n,
                  delay_ms: result.delay_ms,
                  probed_at: result.probed_at,
                }
              : n,
          ),
        );
        query.setQueryData<{ node: ProxyNode; attempts: unknown[] }>(
          ["node", id],
          (old) =>
            old
              ? {
                  ...old,
                  node: {
                    ...old.node,
                    delay_ms: result.delay_ms,
                    probed_at: result.probed_at,
                  },
                }
              : old,
        );
        if (result.ok) {
          setFlashedIds((prev) => new Set(prev).add(id));
          setTimeout(() => {
            setFlashedIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }, 900);
        } else {
          setProbeFailedIds((prev) => new Set(prev).add(id));
          setTimeout(() => {
            setProbeFailedIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }, 2600);
        }
        return result;
      } catch (e) {
        setToast({ message: (e as Error).message, error: true });
        return null;
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [query],
  );

  const probeNodesDirect = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      const queue = [...ids];
      const workers = Array.from(
        { length: Math.min(4, queue.length) },
        async () => {
          while (queue.length > 0) {
            const id = queue.shift();
            if (id) await probeNode(id);
          }
        },
      );
      await Promise.all(workers);
    },
    [probeNode],
  );

  const copyText = useCallback(
    async (text: string, feedback?: string) => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement("textarea");
          area.value = text;
          area.style.position = "fixed";
          area.style.top = "-9999px";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.focus();
          area.select();
          document.execCommand("copy");
          document.body.removeChild(area);
        }
        setToast({
          message: feedback || t("已复制到剪贴板", "Copied to clipboard"),
          error: false,
        });
        return true;
      } catch {
        setToast({
          message: t("复制失败，请手动复制", "Copy failed"),
          error: true,
        });
        return false;
      }
    },
    [t],
  );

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

  const navGroups = [
    {
      title: t("常规", "General"),
      items: [
        { path: "/dashboard", label: t("总览", "Overview"), icon: Compass },
        { path: "/nodes", label: t("代理节点", "Proxy nodes"), icon: Server },
        {
          path: "/sources",
          label: t("订阅管理", "Subscriptions"),
          icon: Layers3,
        },
        { path: "/jobs", label: t("测试任务", "Tasks"), icon: Activity },
      ],
    },
    {
      title: t("账号与系统", "Accounts & System"),
      items: [
        {
          path: "/profiles",
          label: t("AGY 账号", "AGY accounts"),
          icon: Users,
        },
        { path: "/settings", label: t("设置", "Settings"), icon: SettingsIcon },
      ],
    },
  ];

  const mobileTabs = [
    { path: "/dashboard", label: t("总览", "Home"), icon: Compass },
    { path: "/nodes", label: t("节点", "Nodes"), icon: Server },
    { path: "/sources", label: t("订阅", "Sources"), icon: Layers3 },
    { path: "/profiles", label: t("账号", "Accounts"), icon: Users },
    { path: "/jobs", label: t("任务", "Tasks"), icon: Activity },
  ];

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
    probeNode,
    probeNodesDirect,
    probingIds,
    flashedIds,
    probeFailedIds,
    copyText,
  };

  const bindHost = settings.data?.proxy_bind || "127.0.0.1";
  const proxyPort = status.data?.port || settings.data?.port || 7900;

  return (
    <AppContext.Provider value={value}>
      <div className={`app-shell ${mobile ? "mobile-open" : ""}`}>
        {/* Full-width pure white top bar (new-api style) */}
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
                  v{value.status?.version || "0.3.0"}
                </span>
              </NavLink>
            </div>

            <div className="top-nav-right">
              <button
                type="button"
                className="cmd-trigger"
                onClick={() => setShowPalette(true)}
                aria-label={t("快捷搜索", "Quick search")}
              >
                <Search size={14} />
                <span className="cmd-trigger-text">
                  {t("搜索节点或页面", "Search nodes or pages")}
                </span>
                <kbd className="kbd-chip">⌘K</kbd>
              </button>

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
          </div>
        </header>

        <div className="shell-body">
          {/* Pure white grouped left sidebar (new-api style) */}
          <aside className="sidebar">
            <div className="drawer-head mobile-only">
              <div className="brand-link">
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
              {navGroups.map((group) => (
                <div className="nav-group" key={group.title}>
                  <div className="nav-group-label">{group.title}</div>
                  {group.items.map(({ path, label, icon: Icon }) => (
                    <NavLink
                      key={path}
                      to={path}
                      onClick={() => setMobile(false)}
                    >
                      <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{label}</span>
                      {path === "/jobs" && activeJobCount > 0 && (
                        <span className="nav-count mono" aria-hidden="true">
                          {activeJobCount}
                        </span>
                      )}
                    </NavLink>
                  ))}
                </div>
              ))}
            </nav>

            <div className="sidebar-foot">
              <div className="sidebar-foot-row">
                <span
                  className={`status-dot ${value.status?.running ? "live" : ""}`}
                />
                <span>
                  {value.status?.running
                    ? t("代理运行中", "Proxy online")
                    : t("代理已停止", "Proxy offline")}
                </span>
              </div>
              <code className="mono">
                {bindHost}:{proxyPort}
              </code>
            </div>
          </aside>

          {mobile && (
            <div className="sidebar-overlay" onClick={() => setMobile(false)} />
          )}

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

        {!mobile && (
          <nav
            className="mobile-tabbar"
            aria-label={t("快捷导航", "Quick navigation")}
          >
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = location.pathname.startsWith(tab.path);
              return (
                <button
                  key={tab.path}
                  type="button"
                  className={`mobile-tab-item ${isActive ? "is-active" : ""}`}
                  onClick={() => navigate(tab.path)}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span className="mobile-tab-icon">
                    <Icon size={19} strokeWidth={isActive ? 2.1 : 1.75} />
                    {tab.path === "/jobs" && activeJobCount > 0 && (
                      <span className="mobile-tab-badge mono">
                        {activeJobCount}
                      </span>
                    )}
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {showImport && <ImportModal onClose={() => setShowImport(false)} />}

      <CommandPalette
        open={showPalette}
        onClose={() => setShowPalette(false)}
        dark={dark}
        setDark={setDark}
      />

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
