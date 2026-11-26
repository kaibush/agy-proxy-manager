import { ProfileOverview } from "./Profiles";
import { NavLink } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Check,
  Globe,
  Layers3,
  Loader2,
  Play,
  Plus,
  Radio,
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
  const verifiedNodes = nodes.filter((n) => n.status === "verified");
  const recommendations = [...verifiedNodes]
    .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms))
    .slice(0, 6);

  const port = status?.port || settings?.port || 7900;
  const bind = settings?.proxy_bind || "127.0.0.1";
  const selectedProbing = selected ? probingIds.has(selected.id) : false;

  return (
    <>
      <PageTitle title={t("工作空间总览", "Workspace overview")}>
        <button className="button" onClick={openImport}>
          <Plus size={14} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>

      {/* new-api style airy metadata pills bar */}
      <div className="meta-pill-strip">
        <div className="meta-pill-group">
          <span className={`meta-pill ${status?.running ? "is-sky" : ""}`}>
            <span className={`status-dot ${status?.running ? "live" : ""}`} />
            {status?.running
              ? t("默认出口 · 运行中", "Default exit · Online")
              : t("默认出口 · 已停止", "Default exit · Stopped")}
          </span>
          <span className="meta-pill mono">
            <Globe size={12} />
            {bind}:{port}
            <CopyButton
              compact
              value={`${bind}:${port}`}
              label={t("复制代理地址", "Copy proxy address")}
              feedback={t(`已复制 ${bind}:${port}`, `Copied ${bind}:${port}`)}
            />
          </span>
          {selected?.model && (
            <span className="meta-pill mono">{selected.model}</span>
          )}
        </div>
        <button
          className="button small"
          disabled={busy || nodes.length === 0}
          onClick={() =>
            act(
              () => post(status?.running ? "/proxy/stop" : "/proxy/start"),
              t("代理状态已更新", "Proxy status updated"),
            )
          }
        >
          {status?.running ? <Square size={12} /> : <Play size={12} />}
          {status?.running
            ? t("停止代理", "Stop proxy")
            : t("启动代理", "Start proxy")}
        </button>
      </div>

      {/* new-api style airy rounded banner card for active default exit */}
      <section
        className="airy-banner"
        aria-label={t("默认出口连接", "Default connection")}
      >
        <div className="airy-banner-left">
          <span className="airy-banner-emblem" aria-hidden="true">
            <Radio size={20} />
          </span>
          <div className="airy-banner-copy">
            <div className="airy-banner-title-row">
              <h2>
                {selected?.name ||
                  t("尚未选择默认出口节点", "No default exit selected")}
              </h2>
              {selected && (
                <button
                  type="button"
                  className={`delay-pill-btn mono ${selectedProbing ? "is-probing" : ""}`}
                  disabled={selectedProbing}
                  onClick={() => void probeNode(selected.id)}
                  title={t(
                    "单击立即测速默认出口",
                    "Click to probe default exit",
                  )}
                >
                  {selectedProbing ? (
                    <Loader2 size={12} className="spin" />
                  ) : (
                    <>
                      <SignalMeter delay={selected.delay_ms} />
                      <span>
                        {selected.delay_ms
                          ? `${selected.delay_ms} ms`
                          : t("测速", "Probe")}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
            <div className="airy-banner-sub">
              <span>
                <Layers3 size={12} />
                {selected?.subscription ||
                  t(
                    "导入订阅后即可分配默认出口",
                    "Import a subscription to assign a default exit",
                  )}
              </span>
              {selected?.protocol && (
                <span
                  className={`proto-pill mono proto-${selected.protocol.toLowerCase()}`}
                >
                  {protocolLabel(selected.protocol)}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          className="button primary pill"
          disabled={busy || nodes.length === 0}
          onClick={() => submit("best")}
        >
          <Zap size={14} />
          {t("自动优选", "Auto select")}
        </button>
      </section>

      {/* 4 Soft-Corner-Glow Stat Cards (1:1 new-api aesthetic) */}
      <Stats />

      <ProfileOverview />

      <div className="dashboard-grid">
        <section className="panel-card">
          <div className="panel-head">
            <div>
              <h2>{t("值得连接的节点", "Verified exits")}</h2>
              <p>
                {t(
                  "验证可用节点按延迟排序，单击延迟直接重测",
                  "Verified exits ordered by latency. Click any delay to probe.",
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
              <button className="button primary pill" onClick={openImport}>
                <Plus size={14} />
                {t("导入订阅", "Import subscription")}
              </button>
            </Empty>
          ) : (
            <div className="ledger-list">
              {recommendations.map((node, index) => {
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
                          <>
                            <SignalMeter delay={node.delay_ms} />
                            <span className="delay-readout mono good">
                              {node.delay_ms ?? "—"}
                              {node.delay_ms ? <small>ms</small> : null}
                            </span>
                          </>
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
              <p>{t("最近执行的测速与验证记录", "Latest runs")}</p>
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
              {jobs.slice(0, 6).map((job) => {
                const pct = job.total
                  ? Math.min(100, Math.round((job.completed / job.total) * 100))
                  : 0;
                const isRunning = active(job);
                const barTone = isRunning
                  ? "is-running"
                  : job.passed === 0 && job.completed > 0
                    ? "is-empty"
                    : "is-done";
                return (
                  <NavLink
                    className="feed-row-compact"
                    to={`/jobs?job=${encodeURIComponent(job.id)}`}
                    key={job.id}
                  >
                    <div className="feed-compact-main">
                      <span
                        className={`status-dot ${isRunning ? "live" : job.status === "succeeded" && job.passed > 0 ? "live" : ""}`}
                      />
                      <div>
                        <strong>
                          {job.type === "probe"
                            ? t("连接测速", "Latency check")
                            : job.type === "best"
                              ? t("自动优选", "Auto selection")
                              : t("AGY 节点验证", "AGY verification")}
                        </strong>
                        <small>
                          {job.profile ? `${job.profile} · ` : ""}
                          {timeLabel(job.created_at, lang)}
                        </small>
                      </div>
                    </div>

                    <div className="feed-compact-right">
                      <div className="compact-bar small" aria-hidden="true">
                        <span
                          className={barTone}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="mono feed-ratio">
                        <strong
                          className={job.passed > 0 ? "good" : "dense-muted"}
                        >
                          {job.passed}
                        </strong>
                        /{job.total}
                      </span>
                      <Badge status={job.status} />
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
