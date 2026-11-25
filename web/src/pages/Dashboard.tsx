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
  Square,
  Zap,
} from "lucide-react";
import { post, protocolLabel, safeDelay } from "../api";
import { useApp, active, timeLabel } from "../context";
import {
  Badge,
  CopyButton,
  Empty,
  PageTitle,
  SignalMeter,
} from "../components/ui";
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
    probeNode,
    probingIds,
    flashedIds,
    probeFailedIds,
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
          "管理本机默认出口、多账号端口绑定与节点可用性。",
          "Manage local default gateway, per-account endpoints, and node availability.",
        )}
      >
        <button className="button" onClick={openImport}>
          <Plus size={14} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>

      <Stats />

      <section
        className="gateway-bar"
        aria-label={t("默认出口连接", "Default connection")}
      >
        <div className="gateway-bar-main">
          <div className="gateway-bar-top">
            <span className={`badge ${status?.running ? "good" : "neutral"}`}>
              <span className="badge-dot" />
              {status?.running
                ? t("默认出口 · 运行中", "Default exit · Online")
                : t("默认出口 · 已停止", "Default exit · Stopped")}
            </span>
            <span className="endpoint-copy-group">
              <code className="gateway-endpoint mono">
                {bind}:{port}
              </code>
              <CopyButton
                compact
                value={`${bind}:${port}`}
                label={t("复制代理地址", "Copy proxy address")}
                feedback={t(`已复制 ${bind}:${port}`, `Copied ${bind}:${port}`)}
              />
            </span>
          </div>

          <h2 className="gateway-node-name">
            {selected?.name ||
              t("尚未选择默认出口节点", "No default exit selected")}
          </h2>

          <div className="gateway-bar-meta">
            <span>
              <Layers3 size={12} />
              {selected?.subscription ||
                t("导入订阅后即可分配出口", "Import a subscription to begin")}
            </span>
            <span className="mono">
              <SignalMeter delay={selected?.delay_ms ?? null} />
              {selected?.delay_ms
                ? `${selected.delay_ms} ms`
                : t("未测速", "Unmeasured")}
            </span>
            {selected?.model && <code className="mono">{selected.model}</code>}
          </div>
        </div>

        <div className="gateway-bar-actions">
          <button
            className="button primary"
            disabled={busy || nodes.length === 0}
            onClick={() => submit("best")}
          >
            <Zap size={14} />
            {t("自动优选", "Auto select")}
          </button>
          <button
            className="button"
            disabled={busy || nodes.length === 0}
            onClick={() =>
              act(
                () => post(status?.running ? "/proxy/stop" : "/proxy/start"),
                t("代理状态已更新", "Proxy status updated"),
              )
            }
          >
            {status?.running ? <Square size={13} /> : <Play size={13} />}
            {status?.running
              ? t("停止代理", "Stop proxy")
              : t("启动代理", "Start proxy")}
          </button>
        </div>
      </section>

      <ProfileOverview />

      <div className="dashboard-grid">
        <section className="panel-card">
          <div className="panel-head">
            <div>
              <h2>{t("值得连接的节点", "Verified exits")}</h2>
              <p>
                {t(
                  "按实测通过与延迟排序",
                  "Ordered by verification and latency",
                )}
              </p>
            </div>
            <NavLink className="text-action" to="/nodes">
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
                <Plus size={14} />
                {t("导入订阅", "Import subscription")}
              </button>
            </Empty>
          ) : (
            <div className="ledger-list">
              {recommendations.map((node, index) => {
                const ratio = node.delay_ms
                  ? Math.max(
                      8,
                      Math.min(100, (node.delay_ms / maxRecDelay) * 100),
                    )
                  : 0;
                const probing = probingIds.has(node.id);
                const flashed = flashedIds.has(node.id);
                const failed = probeFailedIds.has(node.id);
                const proto = protocolLabel(node.protocol);
                return (
                  <div
                    className={`ledger-row ${node.selected ? "is-active" : ""}`}
                    key={node.id}
                  >
                    <span className="ledger-idx mono">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="ledger-node">
                      <strong>{node.name}</strong>
                      <small>
                        {node.subscription}
                        {proto ? ` · ${proto}` : ""}
                      </small>
                    </div>
                    <div className="ledger-latency">
                      <div className="thin-track" aria-hidden="true">
                        <span style={{ width: `${ratio}%` }} />
                      </div>
                      <button
                        type="button"
                        className={`latency-probe-btn compact ${probing ? "is-probing" : ""} ${flashed ? "is-flashed" : ""} ${failed ? "is-failed" : ""}`}
                        onClick={() => void probeNode(node.id)}
                        disabled={probing}
                        title={t(
                          "点击立即测速（不创建任务）",
                          "Click to measure latency instantly",
                        )}
                        aria-label={t(
                          `立即测速 ${node.name}`,
                          `Probe ${node.name}`,
                        )}
                      >
                        {probing ? (
                          <Loader2 size={12} className="spin" />
                        ) : failed ? (
                          <span className="delay-readout mono slow">
                            {t("超时", "Timeout")}
                          </span>
                        ) : (
                          <span className="delay-readout mono good">
                            {node.delay_ms ?? "—"}
                            {node.delay_ms ? <small>ms</small> : null}
                          </span>
                        )}
                      </button>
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

        <section className="panel-card">
          <div className="panel-head">
            <div>
              <h2>{t("最近任务", "Recent tasks")}</h2>
              <p>{t("最近执行的测速与验证记录", "Latest verification runs")}</p>
            </div>
            <NavLink
              className="text-action"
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
            <div className="feed-list">
              {jobs.slice(0, 5).map((job) => {
                const pct = job.total
                  ? Math.min(100, Math.round((job.completed / job.total) * 100))
                  : 0;
                const jobSources = job.sources || [];
                return (
                  <NavLink
                    className="feed-row"
                    to={`/jobs?job=${encodeURIComponent(job.id)}`}
                    key={job.id}
                  >
                    <span className="feed-status-icon">
                      {active(job) ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                    </span>
                    <div className="feed-body">
                      <div className="feed-head">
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
                        <div className="feed-sources">
                          {jobSources.join(" · ")}
                        </div>
                      )}
                      <div className="feed-meta">
                        <span>{timeLabel(job.created_at, lang)}</span>
                        <span className="mono">
                          {job.completed}/{job.total} ({pct}%)
                        </span>
                      </div>
                    </div>
                  </NavLink>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
