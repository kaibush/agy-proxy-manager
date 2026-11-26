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
    <section className="stat-cards-grid" aria-label={t("关键指标", "Metrics")}>
      <div className="stat-card glow-amber">
        <div className="stat-card-top">
          <span className="stat-card-label">
            {t("全部节点", "Total nodes")}
          </span>
          <span className="stat-icon-bubble tone-amber" aria-hidden="true">
            <Server size={15} />
          </span>
        </div>
        <strong className="stat-card-val tabular">
          {status?.nodes ?? "—"}
        </strong>
        <span className="stat-card-sub">
          {t("已导入节点池", "Imported pool")}
        </span>
      </div>

      <div className="stat-card glow-mint">
        <div className="stat-card-top">
          <span className="stat-card-label">{t("验证可用", "Verified")}</span>
          <span className="stat-icon-bubble tone-mint" aria-hidden="true">
            <ShieldCheck size={15} />
          </span>
        </div>
        <strong className="stat-card-val tabular">
          {status?.verified ?? "—"}
        </strong>
        <span className="stat-card-sub">
          {total > 0
            ? t(`可用占比 ${passRatio}%`, `${passRatio}% pass rate`)
            : t("尚未检测", "Not checked")}
        </span>
      </div>

      <div className="stat-card glow-sky">
        <div className="stat-card-top">
          <span className="stat-card-label">
            {t("最低可用延迟", "Lowest latency")}
          </span>
          <span className="stat-icon-bubble tone-sky" aria-hidden="true">
            <Zap size={15} />
          </span>
        </div>
        <strong className="stat-card-val tabular">
          {fastest?.delay_ms ? `${fastest.delay_ms} ms` : "—"}
        </strong>
        <span className="stat-card-sub" title={fastest?.name}>
          {fastest?.name || t("待测速验证", "Pending check")}
        </span>
      </div>

      <div className="stat-card glow-cyan">
        <div className="stat-card-top">
          <span className="stat-card-label">
            {t("订阅来源", "Subscriptions")}
          </span>
          <span className="stat-icon-bubble tone-cyan" aria-hidden="true">
            <Layers3 size={15} />
          </span>
        </div>
        <strong className="stat-card-val tabular">
          {status?.sources ?? "—"}
        </strong>
        <span className="stat-card-sub">
          {t("本机独立保存", "Stored locally")}
        </span>
      </div>
    </section>
  );
}
