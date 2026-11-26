import { Layers3, Server, ShieldCheck, Zap } from "lucide-react";
import { safeDelay } from "../api";
import { useApp } from "../context";

export function Stats() {
  const { t, status, nodes } = useApp();
  const total = status?.nodes ?? 0;
  const verifiedNodes = nodes.filter((n) => n.status === "verified");
  const verifiedCount = status?.verified ?? verifiedNodes.length;
  const passRatio = total > 0 ? Math.round((verifiedCount / total) * 100) : 0;
  const fastest = verifiedNodes
    .filter((n) => n.delay_ms)
    .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms))[0];

  return (
    <section className="metric-strip" aria-label={t("关键指标", "Metrics")}>
      <div className="metric-item">
        <div className="metric-head-inline">
          <span className="metric-label">{t("全部节点", "Total nodes")}</span>
          <span className="kpi-icon tone-slate" aria-hidden="true">
            <Server size={13} />
          </span>
        </div>
        <strong className="metric-num mono">{status?.nodes ?? "—"}</strong>
        <span className="metric-sub">
          {t("已导入节点总数", "Imported pool")}
        </span>
      </div>

      <div className="metric-item">
        <div className="metric-head-inline">
          <span className="metric-label">{t("验证可用", "Verified")}</span>
          <span className="kpi-head-right">
            {total > 0 && <span className="metric-pct mono">{passRatio}%</span>}
            <span className="kpi-icon tone-coral" aria-hidden="true">
              <ShieldCheck size={13} />
            </span>
          </span>
        </div>
        <strong className="metric-num mono good">
          {status?.verified ?? "—"}
        </strong>
        <div className="thin-track" aria-hidden="true">
          <span style={{ width: `${passRatio}%` }} />
        </div>
      </div>

      <div className="metric-item">
        <div className="metric-head-inline">
          <span className="metric-label">
            {t("最低可用延迟", "Lowest latency")}
          </span>
          <span className="kpi-icon tone-amber" aria-hidden="true">
            <Zap size={13} />
          </span>
        </div>
        <strong className="metric-num mono">
          {fastest?.delay_ms ?? "—"}
          {fastest?.delay_ms ? <small>ms</small> : null}
        </strong>
        <span className="metric-sub">
          {fastest?.subscription || t("待测速验证", "Pending check")}
        </span>
      </div>

      <div className="metric-item">
        <div className="metric-head-inline">
          <span className="metric-label">{t("订阅来源", "Subscriptions")}</span>
          <span className="kpi-icon tone-rose" aria-hidden="true">
            <Layers3 size={13} />
          </span>
        </div>
        <strong className="metric-num mono">{status?.sources ?? "—"}</strong>
        <span className="metric-sub">
          {t("本机独立保存", "Stored locally")}
        </span>
      </div>
    </section>
  );
}
