import {
  Clock,
  Layers3,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, post } from "../api";
import { useApp, timeLabel } from "../context";
import { PageTitle } from "../components/ui";

export function Sources() {
  const { t, sources, nodes, openImport, act, busy, lang, status } = useApp();
  return (
    <>
      <PageTitle
        title={t("订阅管理", "Subscriptions")}
        description={t(
          "你的节点，你的配置。导入后独立保存，不依赖其他代理软件。",
          "Your nodes, your configuration. Saved independently after import.",
        )}
      >
        <button className="button primary" onClick={openImport}>
          <Plus size={17} />
          {t("导入订阅", "Import subscription")}
        </button>
      </PageTitle>
      <div className="source-grid">
        {sources.map((source) => {
          const available = nodes.filter(
            (n) => n.source_id === source.id && n.status === "verified",
          ).length;
          return (
            <section className="source-card" key={source.id}>
              <div className="source-card-top">
                <span className="source-emblem">
                  <Layers3 size={24} />
                </span>
                <span className="badge neutral">
                  {source.remote
                    ? t("在线订阅", "Subscription URL")
                    : t("本地导入", "Local import")}
                </span>
              </div>
              <h2>{source.name}</h2>
              <p>
                {t("已独立保存的节点来源", "An independently saved source")}
              </p>
              <div className="source-card-stats">
                <div>
                  <strong>{source.count}</strong>
                  <span>{t("节点", "nodes")}</span>
                </div>
                <div>
                  <strong className="green-text">{available}</strong>
                  <span>{t("验证可用", "verified")}</span>
                </div>
              </div>
              <div className="source-updated">
                <Clock size={14} />
                {t("上次更新", "Updated")} {timeLabel(source.updated_at, lang)}
              </div>
              <div className="source-card-actions">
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
                  <RefreshCw size={15} />
                  {t("更新订阅", "Update")}
                </button>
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
                  <Trash2 size={16} />
                  {t("删除订阅", "Delete")}
                </button>
              </div>
            </section>
          );
        })}
        <button className="add-source-card" onClick={openImport}>
          <span className="empty-icon">
            <Plus size={24} />
          </span>
          <strong>{t("添加一个新来源", "Add another source")}</strong>
          <span>
            {t(
              "订阅 URL · YAML · 节点链接",
              "Subscription URL · YAML · Node URI",
            )}
          </span>
        </button>
      </div>
      <section className="panel source-help">
        <ShieldCheck size={23} />
        <div>
          <h3>
            {t("导入一次，独立运行。", "Import once. Run independently.")}
          </h3>
          <p>
            {t(
              "订阅的私密链接只保存在本机，不会显示在面板或打包到项目中。更新时保留未变更节点的验证结果。",
              "Private subscription URLs stay on this machine. They are not exposed in the panel or bundled with the project. Unchanged nodes retain their verification results.",
            )}
          </p>
        </div>
      </section>
    </>
  );
}
