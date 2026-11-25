import {
  Clock,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, post } from "../api";
import { useApp, timeLabel } from "../context";
import { PageTitle } from "../components/ui";

export function Sources() {
  const { t, sources, nodes, openImport, act, busy, lang, status, submit } =
    useApp();

  return (
    <>
      <PageTitle
        title={t("订阅管理", "Subscriptions")}
        description={t(
          "导入后在本机独立保存，更新时自动保留未变更节点的验证结果。",
          "Saved locally after import. Unchanged nodes retain their verification status on refresh.",
        )}
      >
        <button className="button primary" onClick={openImport}>
          <Plus size={15} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>

      <div className="source-grid">
        {sources.map((source) => {
          const available = nodes.filter(
            (n) => n.source_id === source.id && n.status === "verified",
          ).length;
          const pct =
            source.count > 0 ? Math.round((available / source.count) * 100) : 0;

          return (
            <section className="source-card" key={source.id}>
              <div className="source-card-top">
                <span className="source-kind-pill">
                  {source.remote
                    ? t("在线订阅", "Subscription URL")
                    : t("本地导入", "Local file")}
                </span>
                <span className="ratio-pill">{pct}%</span>
              </div>

              <div className="source-card-body">
                <h2>{source.name}</h2>
                <div className="source-updated">
                  <Clock size={12} />
                  <span>
                    {t("上次更新", "Updated")}{" "}
                    {timeLabel(source.updated_at, lang)}
                  </span>
                </div>

                <div className="source-metrics">
                  <div>
                    <span className="source-metric-label">
                      {t("节点总数", "Total nodes")}
                    </span>
                    <strong className="mono">{source.count}</strong>
                  </div>
                  <div>
                    <span className="source-metric-label">
                      {t("验证可用", "Verified")}
                    </span>
                    <strong className="mono good">{available}</strong>
                  </div>
                </div>

                <div className="thin-track" aria-hidden="true">
                  <span style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div className="source-card-foot">
                <div className="source-foot-left">
                  <button
                    className="button small"
                    disabled={busy || !source.remote}
                    onClick={() =>
                      act(
                        () => post(`/sources/${source.id}/update`),
                        t("订阅更新完成", "Subscription updated"),
                      )
                    }
                  >
                    <RefreshCw size={13} />
                    {t("更新订阅", "Update")}
                  </button>
                  <button
                    className="button small"
                    disabled={busy || source.count === 0}
                    onClick={() => submit("test", [], "", undefined, source.id)}
                  >
                    <Play size={12} />
                    {t("验证", "Verify")}
                  </button>
                </div>
                <button
                  className="button small danger"
                  aria-label={t(
                    `删除订阅 ${source.name}`,
                    `Delete subscription ${source.name}`,
                  )}
                  title={
                    (status?.active_jobs || 0) > 0
                      ? t(
                          "请等待测试任务结束后删除",
                          "Wait for active tasks to finish before deleting",
                        )
                      : undefined
                  }
                  disabled={busy || (status?.active_jobs || 0) > 0}
                  onClick={() => {
                    if (
                      window.confirm(
                        t(
                          `删除订阅「${source.name}」及其 ${source.count} 个节点？此操作无法撤销。`,
                          `Delete subscription “${source.name}” and its ${source.count} nodes? This cannot be undone.`,
                        ) +
                          (source.count > 0 && source.count === nodes.length
                            ? "\n" +
                              t(
                                "删除后没有剩余节点，代理将停止。",
                                "No nodes will remain, so the proxy will stop.",
                              )
                            : ""),
                      )
                    )
                      act(
                        async () => {
                          await api(`/sources/${source.id}`, {
                            method: "DELETE",
                          });
                        },
                        t("订阅已删除", "Subscription removed"),
                      );
                  }}
                >
                  <Trash2 size={13} />
                  {t("删除订阅", "Delete")}
                </button>
              </div>
            </section>
          );
        })}

        <button className="add-source-slot" onClick={openImport}>
          <span className="slot-plus">
            <Plus size={19} />
          </span>
          <strong>{t("添加一个新来源", "Add another source")}</strong>
          <span>
            {t("订阅 URL · YAML · 节点链接", "URL · YAML · Node URI")}
          </span>
        </button>
      </div>

      <div className="isolation-banner">
        <ShieldCheck size={16} />
        <div className="isolation-copy">
          <strong>
            {t("私密链接仅留存本机", "Private URLs remain strictly local")}
          </strong>
          <span>
            {t(
              "订阅链接不会回显到界面或打包进产物；更新订阅时未改动节点会保留既有验证结果。",
              "Subscription URLs are never exposed back to the UI; unchanged nodes preserve previous verification results.",
            )}
          </span>
        </div>
      </div>
    </>
  );
}
