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
    <section className="bento-metrics" aria-label={t("关键指标", "Metrics")}>
      <div className="bento-card">
        <span className="bento-label">{t("全部节点", "Total nodes")}</span>
        <div className="bento-value">{status?.nodes ?? "—"}</div>
        <p className="bento-sub">
          {t("来自所有已导入订阅", "Across imported subscriptions")}
        </p>
      </div>

      <div className="bento-card">
        <div className="bento-label-row">
          <span className="bento-label">{t("验证可用", "Verified nodes")}</span>
          {total > 0 && <span className="ratio-pill">{passRatio}%</span>}
        </div>
        <div className="bento-value good">{status?.verified ?? "—"}</div>
        <div className="thin-track" aria-hidden="true">
          <span style={{ width: `${passRatio}%` }} />
        </div>
      </div>

      <div className="bento-card">
        <span className="bento-label">
          {t("最低可用延迟", "Fastest verified")}
        </span>
        <div className="bento-value">
          {fastest?.delay_ms ?? "—"}
          {fastest?.delay_ms ? <small>ms</small> : null}
        </div>
        <p className="bento-sub">
          {fastest?.subscription || t("先测速，再验证", "Measure, then verify")}
        </p>
      </div>

      <div className="bento-card">
        <span className="bento-label">{t("订阅来源", "Subscriptions")}</span>
        <div className="bento-value">{status?.sources ?? "—"}</div>
        <p className="bento-sub">
          {t("独立保存，随时更新", "Saved independently")}
        </p>
      </div>
    </section>
  );
}
