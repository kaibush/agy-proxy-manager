import { ProfileOverview } from "./Profiles";
import { NavLink } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Layers3,
  Loader2,
  Play,
  Plus,
  Radio,
  ShieldCheck,
  Square,
  Zap,
} from "lucide-react";
import { post, safeDelay } from "../api";
import { useApp, active, timeLabel } from "../context";
import { Badge, Empty, PageTitle, SignalMeter } from "../components/ui";
import { Stats } from "../components/Stats";

export function Dashboard() {
  const {
    t,
    status,
    nodes,
    submit,
    busy,
    openImport,
    act,
    jobs,
    lang,
    settings,
  } = useApp();
  const selected = nodes.find((n) => n.selected);
  const recommendations = nodes
    .filter((n) => n.status === "verified")
    .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms))
    .slice(0, 6);

  const maxRecDelay = Math.max(
    ...recommendations.map((n) => n.delay_ms || 0),
    300,
  );
  const port = status?.port || settings?.port || 7900;
  const bind = settings?.proxy_bind || "127.0.0.1";

  return (
    <>
      <PageTitle
        title={t("工作空间总览", "Workspace overview")}
        description={t(
          "实时掌控多账号独立出口、实测节点延迟排行与后台验证流。",
          "Monitor multi-account exits, verified latency rankings, and live verification streams.",
        )}
      >
        <button className="button" onClick={openImport}>
          <Plus size={15} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>

      <section
        className="hero-spotlight"
        aria-label={t("默认出口连接", "Default connection")}
      >
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-glow-secondary" aria-hidden="true" />
        <div className="hero-radar" aria-hidden="true">
          <Radio size={26} />
          <span className="radar-ring ring-1" />
          <span className="radar-ring ring-2" />
        </div>

        <div className="hero-main">
          <div className="hero-status-row">
            <span className="hero-live-pill">
              <span className={`pulse-dot ${status?.running ? "live" : ""}`} />
              {status?.running
                ? t("默认出口 · 运行中", "Default exit · Online")
                : t("默认出口 · 已停止", "Default exit · Offline")}
            </span>
            <span className="hero-chip mono">
              HTTP / SOCKS · {bind}:{port}
            </span>
          </div>

          <h2 className="hero-title">
            {selected?.name ||
              t("准备好你的第一个出口", "Ready for your first exit")}
          </h2>

          <div className="hero-meta">
            <span className="hero-meta-item">
              <Layers3 size={13} />
              {selected?.subscription ||
                t("导入订阅后即可开始", "Import a subscription to get started")}
            </span>
            <span className="hero-meta-item mono">
              <SignalMeter delay={selected?.delay_ms ?? null} />
              {selected?.delay_ms
                ? `${selected.delay_ms} ms`
                : t("未测速", "Unmeasured")}
            </span>
            {selected?.model && (
              <span className="hero-meta-item mono">{selected.model}</span>
            )}
          </div>
        </div>

        <div className="hero-actions">
          <button
            className="button hero-primary"
            disabled={busy || nodes.length === 0}
            onClick={() => submit("best")}
          >
            <Zap size={15} />
            {t("自动优选", "Auto select")}
          </button>
          <button
            className="button hero-glass"
            disabled={busy || nodes.length === 0}
            onClick={() =>
              act(
                () => post(status?.running ? "/proxy/stop" : "/proxy/start"),
                t("代理状态已更新", "Proxy status updated"),
              )
            }
          >
            {status?.running ? <Square size={14} /> : <Play size={14} />}
            {status?.running
              ? t("停止代理", "Stop proxy")
              : t("启动代理", "Start proxy")}
          </button>
        </div>
      </section>

      <Stats />

      <ProfileOverview />

      <div className="dashboard-grid">
        <section className="surface-card">
          <div className="card-head">
            <div>
              <h2>{t("值得连接的节点", "Nodes worth connecting")}</h2>
              <p>
                {t(
                  "按实测可用性和延迟由低到高排列",
                  "Verified exits ordered by measured latency",
                )}
              </p>
            </div>
            <NavLink className="link-action" to="/nodes">
              {t("查看全部", "View all")}
              <ArrowUpRight size={14} />
            </NavLink>
          </div>

          {recommendations.length === 0 ? (
            <Empty
              title={t("还没有验证记录", "No verification yet")}
              description={t(
                "先导入订阅，然后运行节点测试。",
                "Import a subscription, then run node verification.",
              )}
            >
              <button className="button primary" onClick={openImport}>
                <Plus size={15} />
                {t("导入订阅", "Import subscription")}
              </button>
            </Empty>
          ) : (
            <div className="ranked-list">
              {recommendations.map((node, index) => {
                const ratio = node.delay_ms
                  ? Math.max(
                      10,
                      Math.min(100, (node.delay_ms / maxRecDelay) * 100),
                    )
                  : 0;
                return (
                  <div
                    className={`ranked-row ${node.selected ? "is-active" : ""}`}
                    key={node.id}
                  >
                    <span className={`rank-pill rank-${index + 1} mono`}>
                      {index + 1}
                    </span>
                    <div className="ranked-node">
                      <strong>{node.name}</strong>
                      <small>{node.subscription}</small>
                    </div>
                    <div className="ranked-latency">
                      <div className="thin-track" aria-hidden="true">
                        <span style={{ width: `${ratio}%` }} />
                      </div>
                      <span className="delay-readout mono good">
                        {node.delay_ms ?? "—"}
                        {node.delay_ms ? <small>ms</small> : null}
                      </span>
                    </div>
                    <button
                      className={`button small ${node.selected ? "selected" : ""}`}
                      disabled={busy || node.selected}
                      onClick={() =>
                        act(
                          () => post(`/nodes/${node.id}/select`),
                          t(
                            "默认出口已切换并保存",
                            "Default exit switched and saved",
                          ),
                        )
                      }
                    >
                      {node.selected ? (
                        <>
                          <Check size={13} />
                          {t("默认已选", "Default selected")}
                        </>
                      ) : (
                        t("设为默认出口", "Use for default")
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="surface-card">
          <div className="card-head">
            <div>
              <h2>{t("最近任务", "Recent tasks")}</h2>
              <p>
                {t(
                  "每一次切换都有实测记录支撑",
                  "Every exit decision backed by a check",
                )}
              </p>
            </div>
            <NavLink
              className="link-action"
              to="/jobs"
              aria-label={t("查看全部任务", "View all tasks")}
            >
              {t("任务队列", "Queue")}
              <ArrowUpRight size={14} />
            </NavLink>
          </div>

          {jobs.length === 0 ? (
            <Empty
              icon={Activity}
              title={t("暂无测试任务", "No tasks yet")}
              description={t(
                "测试结果会显示在这里。",
                "Your test results will appear here.",
              )}
            />
          ) : (
            <div className="activity-feed">
              {jobs.slice(0, 5).map((job) => {
                const pct = job.total
                  ? Math.min(100, Math.round((job.completed / job.total) * 100))
                  : 0;
                const jobSources = job.sources || [];
                return (
                  <NavLink
                    className="activity-item clickable"
                    to={`/jobs?job=${encodeURIComponent(job.id)}`}
                    key={job.id}
                  >
                    <span
                      className={`activity-icon ${active(job) ? "running" : ""}`}
                    >
                      {active(job) ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <CheckCircle2 size={15} />
                      )}
                    </span>
                    <div className="activity-body">
                      <div className="activity-head">
                        <strong>
                          {job.type === "probe"
                            ? t("连接测速", "Latency check")
                            : job.type === "best"
                              ? t("自动优选", "Auto selection")
                              : t("AGY 节点验证", "AGY verification")}
                        </strong>
                        <Badge status={job.status} />
                      </div>
                      {jobSources.length > 0 && (
                        <div className="activity-sources">
                          <Layers3 size={11} />
                          <span>{jobSources.join(" · ")}</span>
                        </div>
                      )}
                      <div className="activity-meta">
                        <span>{timeLabel(job.created_at, lang)}</span>
                        <span className="mono">
                          {job.completed}/{job.total} · {pct}%
                        </span>
                      </div>
                      <div className="thin-track" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </NavLink>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <div className="isolation-banner">
        <ShieldCheck size={16} />
        <div className="isolation-copy">
          <strong>
            {t(
              "独立隔离出口，其他服务照常直连",
              "Isolated local gateway — other services stay direct",
            )}
          </strong>
          <span>
            {t(
              "仅暴露本机代理端口，不修改系统代理、路由表或 TUN 虚拟网卡。",
              "Exposes a dedicated local port without touching system proxy, routing tables, or TUN.",
            )}
          </span>
        </div>
      </div>
    </>
  );
}
