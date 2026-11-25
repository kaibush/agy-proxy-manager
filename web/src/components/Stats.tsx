import { Globe2, Layers3, ShieldCheck, Zap } from "lucide-react";
import { safeDelay } from "../api";
import { useApp } from "../context";

export function Stats() {
  const { t, status, nodes } = useApp();
  const verified = nodes.filter((n) => n.status === "verified");
  const fastest = verified
    .filter((n) => n.delay_ms)
    .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms))[0];
  const items = [
    {
      label: t("全部节点", "Total nodes"),
      value: status?.nodes ?? "—",
      sub: t("来自所有已导入订阅", "Across imported subscriptions"),
      icon: Globe2,
      color: "blue",
    },
    {
      label: t("验证可用", "Verified nodes"),
      value: status?.verified ?? "—",
      sub: t("通过真实 AGY 请求", "Passed real AGY requests"),
      icon: ShieldCheck,
      color: "green",
    },
    {
      label: t("最低可用延迟", "Fastest verified"),
      value: fastest?.delay_ms ?? "—",
      unit: fastest ? "ms" : "",
      sub: fastest?.subscription || t("先测速，再验证", "Measure, then verify"),
      icon: Zap,
      color: "amber",
    },
    {
      label: t("订阅来源", "Subscriptions"),
      value: status?.sources ?? "—",
      sub: t("独立保存，随时更新", "Saved independently"),
      icon: Layers3,
      color: "purple",
    },
  ];
  return (
    <div className="stats-grid">
      {items.map((item) => (
        <section className="stat-card" key={item.label}>
          <div className="stat-heading">
            <span>{item.label}</span>
            <span className={`stat-icon ${item.color}`}>
              <item.icon size={19} />
            </span>
          </div>
          <strong>
            {item.value}
            <small>{item.unit}</small>
          </strong>
          <p>{item.sub}</p>
        </section>
      ))}
    </div>
  );
}
