import { NavLink } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Globe2,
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
import { Badge, Empty, PageTitle } from "../components/ui";

import { Stats } from "../components/Stats";

export function Dashboard() {
  const { t, status, nodes, submit, busy, openImport, act, jobs, lang } =
    useApp();
  const selected = nodes.find((n) => n.selected);
  const recommendations = nodes
    .filter((n) => n.status === "verified")
    .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms))
    .slice(0, 5);
  return (
    <>
      <PageTitle
        title={t("工作空间总览", "Workspace overview")}
        description={t(
          "在一个地方，管理你的订阅、代理与连接质量。",
          "Your subscriptions, proxy and connection quality, in one place.",
        )}
      >
        <button className="button" onClick={openImport}>
          <Plus size={17} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>
      <Stats />
      <section className="connection-card">
        <div className="connection-art">
          <Radio size={40} />
          <span />
          <span />
        </div>
        <div className="connection-copy">
          <span className="eyebrow">{t("当前连接", "CURRENT CONNECTION")}</span>
          <h2>
            {selected?.name ||
              t("准备好你的第一个出口", "Ready for your first exit")}
          </h2>
          <div className="connection-meta">
            <span>
              <Layers3 size={14} />
              {selected?.subscription ||
                t("导入订阅后即可开始", "Import a subscription to get started")}
            </span>
            {selected?.delay_ms && (
              <span>
                <Zap size={14} />
                {selected.delay_ms} ms
              </span>
            )}
            <span className="mono">HTTP / SOCKS · {status?.port || 7900}</span>
          </div>
        </div>
        <div className="connection-actions">
          <button
            className="button primary"
            disabled={busy || nodes.length === 0}
            onClick={() => submit("best")}
          >
            <Zap size={17} />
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
            {status?.running ? <Square size={15} /> : <Play size={15} />}{" "}
            {status?.running
              ? t("停止代理", "Stop proxy")
              : t("启动代理", "Start proxy")}
          </button>
        </div>
      </section>
      <div className="dashboard-columns">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{t("值得连接的节点", "Nodes worth connecting")}</h2>
              <p>
                {t(
                  "按实测可用性和连接延迟排列",
                  "Verified nodes ordered by measured latency",
                )}
              </p>
            </div>
            <NavLink className="text-link" to="/nodes">
              {t("查看全部", "View all")}
              <ArrowRight size={15} />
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
                <Plus size={16} />
                {t("导入订阅", "Import subscription")}
              </button>
            </Empty>
          ) : (
            <div className="recommendation-list">
              {recommendations.map((node, index) => (
                <div className="recommendation" key={node.id}>
                  <span className="rank">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="node-emblem">
                    <Globe2 size={18} />
                  </span>
                  <div className="recommendation-name">
                    <strong>{node.name}</strong>
                    <small>{node.subscription}</small>
                  </div>
                  <span className="delay good">
                    {node.delay_ms || "—"}
                    <small>{node.delay_ms ? "ms" : ""}</small>
                  </span>
                  <button
                    className={`button small ${node.selected ? "selected" : ""}`}
                    disabled={busy || node.selected}
                    onClick={() =>
                      act(
                        () => post(`/nodes/${node.id}/select`),
                        t("出口已切换并保存", "Exit switched and saved"),
                      )
                    }
                  >
                    {node.selected ? (
                      <>
                        <Check size={14} />
                        {t("当前", "Current")}
                      </>
                    ) : (
                      t("连接", "Connect")
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{t("最近任务", "Recent tasks")}</h2>
              <p>
                {t(
                  "每一次连接，都有据可查",
                  "Every connection, backed by a check",
                )}
              </p>
            </div>
            <NavLink className="text-link" to="/jobs">
              <ArrowRight size={16} />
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
            <div className="recent-jobs">
              {jobs.slice(0, 4).map((job) => (
                <div className="recent-job" key={job.id}>
                  <span className={`task-icon ${active(job) ? "blue" : ""}`}>
                    {active(job) ? (
                      <Loader2 className="spin" size={19} />
                    ) : (
                      <CheckCircle2 size={19} />
                    )}
                  </span>
                  <div>
                    <strong>
                      {job.type === "probe"
                        ? t("连接测速", "Latency check")
                        : job.type === "best"
                          ? t("自动优选", "Auto selection")
                          : t("AGY 节点验证", "AGY verification")}
                    </strong>
                    <small>
                      {timeLabel(job.created_at, lang)} · {job.completed}/
                      {job.total}
                    </small>
                  </div>
                  <Badge status={job.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <div className="info-strip">
        <ShieldCheck size={20} />
        <div>
          <strong>
            {t(
              "你的其他服务，照常直连。",
              "Other services keep their direct connection.",
            )}
          </strong>
          <p>
            {t(
              "代理只提供独立的本机入口，不修改系统代理、路由或 TUN。",
              "An independent local proxy endpoint. No changes to system proxy, routing or TUN.",
            )}
          </p>
        </div>
      </div>
    </>
  );
}
