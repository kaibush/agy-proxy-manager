import { useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  Download,
  FileCode2,
  Filter,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { api, post, type Source, type SourceDetail } from "../api";
import { useApp, timeLabel } from "../context";
import { CopyButton, Modal, PageTitle } from "../components/ui";

export function Sources() {
  const { t, sources, nodes, openImport, act, busy, lang, status, submit } =
    useApp();
  const [editingSource, setEditingSource] = useState<{
    source: Source;
    tab: "edit" | "yaml";
  } | null>(null);

  return (
    <>
      <PageTitle
        title={t("订阅管理", "Subscriptions")}
        description={t(
          "导入后在本机独立保存，支持随时查看当前配置与编辑订阅，更新时自动保留未变更节点的验证结果。",
          "Saved locally after import. Inspect or edit any subscription anytime while preserving verification status for unchanged nodes.",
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
                <div className="source-card-badges">
                  <span className="source-kind-pill">
                    {source.remote
                      ? t("在线订阅", "Subscription URL")
                      : t("本地导入", "Local file")}
                  </span>
                  {source.exclude_pattern && (
                    <span
                      className="source-filter-pill"
                      title={source.exclude_pattern}
                    >
                      <Filter size={10} aria-hidden="true" />
                      {t("正则排除", "Regex filter")}
                    </span>
                  )}
                </div>
                <span className="ratio-pill">{pct}%</span>
              </div>

              <div className="source-card-body">
                <h2>
                  <button
                    type="button"
                    className="source-title-trigger"
                    onClick={() => setEditingSource({ source, tab: "edit" })}
                    title={t(
                      "点击查看或编辑订阅配置",
                      "Click to view or edit subscription config",
                    )}
                  >
                    {source.name}
                  </button>
                </h2>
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
                    <strong className="tabular">{source.count}</strong>
                  </div>
                  <div>
                    <span className="source-metric-label">
                      {t("验证可用", "Verified")}
                    </span>
                    <strong className="tabular good">{available}</strong>
                  </div>
                </div>

                <div className="thin-track" aria-hidden="true">
                  <span style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div className="source-card-foot">
                <div className="source-foot-left">
                  <button
                    type="button"
                    className="button small"
                    aria-label={t(
                      `配置与编辑 ${source.name}`,
                      `Configure and edit ${source.name}`,
                    )}
                    onClick={() => setEditingSource({ source, tab: "edit" })}
                  >
                    <SlidersHorizontal size={12} />
                    {t("配置 / 编辑", "Edit")}
                  </button>
                  <button
                    type="button"
                    className="button small"
                    disabled={busy || !source.remote}
                    onClick={() =>
                      act(
                        () => post(`/sources/${source.id}/update`),
                        t("订阅更新完成", "Subscription updated"),
                      )
                    }
                  >
                    <RefreshCw size={12} />
                    {t("更新", "Update")}
                  </button>
                  <button
                    type="button"
                    className="button small"
                    disabled={busy || source.count === 0}
                    onClick={() => submit("test", [], "", undefined, source.id)}
                  >
                    <Play size={12} />
                    {t("验证", "Verify")}
                  </button>
                </div>
                <button
                  type="button"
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
                  {t("删除", "Delete")}
                </button>
              </div>
            </section>
          );
        })}

        <button className="add-source-slot" onClick={openImport}>
          <span className="slot-plus">
            <Plus size={17} />
          </span>
          <strong>{t("添加一个新来源", "Add another source")}</strong>
          <span>
            {t("订阅 URL · YAML · 节点链接", "URL · YAML · Node URI")}
          </span>
        </button>
      </div>

      <p className="footnote-line">
        <ShieldCheck size={13} aria-hidden="true" />
        <span>
          {t(
            "订阅配置仅保存在本机数据库，不会打包进产物；点击「配置 / 编辑」可查看当前 YAML 配置、修改链接或排除规则，重命名订阅时自动保留验证结果与多账号出口绑定。",
            "Subscription configs stay strictly local. Use Edit to inspect YAML, update URLs or exclusion rules; renaming automatically preserves verifications and slot bindings.",
          )}
        </span>
      </p>

      {editingSource && (
        <SourceEditorModal
          source={editingSource.source}
          initialTab={editingSource.tab}
          onClose={() => setEditingSource(null)}
        />
      )}
    </>
  );
}

function SourceEditorModal({
  source,
  initialTab,
  onClose,
}: {
  source: Source;
  initialTab: "edit" | "yaml";
  onClose: () => void;
}) {
  const { t, act, busy, lang } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"edit" | "yaml">(initialTab);
  const [mode, setMode] = useState<"url" | "content">(
    source.remote ? "url" : "content",
  );
  const [name, setName] = useState(source.name);
  const [url, setURL] = useState("");
  const [content, setContent] = useState("");
  const [pattern, setPattern] = useState(source.exclude_pattern || "");
  const [hydrated, setHydrated] = useState(false);
  const urlInputId = useId();
  const contentInputId = useId();

  const detailQuery = useQuery({
    queryKey: ["source-detail", source.id],
    queryFn: () => api<SourceDetail>(`/sources/${source.id}`),
    staleTime: 0,
  });

  useEffect(() => {
    const d = detailQuery.data;
    if (!d || hydrated) return;
    setName(d.name);
    setURL(d.url || "");
    setPattern(d.exclude_pattern || "");
    setContent(d.content || "");
    setMode(d.remote ? "url" : "content");
    setHydrated(true);
  }, [detailQuery.data, hydrated]);

  async function loadFile(file?: File) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return;
    setContent(await file.text());
  }

  function downloadYAML() {
    const text = detailQuery.data?.content || content;
    if (!text) return;
    const blob = new Blob([text], { type: "text/yaml;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `${(name || source.name).replace(/[\\/:*?"<>|]/g, "_")}.yaml`;
    a.click();
    URL.revokeObjectURL(href);
  }

  async function handleSubmit(refresh: boolean) {
    const payload = {
      name: name.trim(),
      url: mode === "url" ? url.trim() : "",
      content: mode === "content" ? content : "",
      exclude_pattern: pattern,
      refresh,
    };
    const ok = await act(
      () =>
        api(`/sources/${source.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      refresh
        ? t("订阅配置已保存并拉取最新节点", "Subscription saved and refreshed")
        : t("订阅配置已保存", "Subscription configuration saved"),
    );
    if (ok) {
      await queryClient.invalidateQueries({
        queryKey: ["source-detail", source.id],
      });
      onClose();
    }
  }

  const detail = detailQuery.data;
  const yamlText = detail?.content || "";
  const yamlLines = yamlText ? yamlText.split("\n").length : 0;

  return (
    <Modal
      wide
      title={t(`订阅配置 · ${source.name}`, `Subscription · ${source.name}`)}
      description={t(
        `当前 ${detail?.count ?? source.count} 个节点 · 上次更新 ${timeLabel(detail?.updated_at || source.updated_at, lang)}`,
        `${detail?.count ?? source.count} nodes · Updated ${timeLabel(detail?.updated_at || source.updated_at, lang)}`,
      )}
      onClose={onClose}
    >
      <div className="source-modal-body">
        <div className="source-modal-tabs">
          <div className="tab-pills">
            <button
              type="button"
              className={tab === "edit" ? "active" : ""}
              onClick={() => setTab("edit")}
            >
              <SlidersHorizontal size={12} />
              <span>{t("编辑订阅", "Edit subscription")}</span>
            </button>
            <button
              type="button"
              className={tab === "yaml" ? "active" : ""}
              onClick={() => setTab("yaml")}
            >
              <FileCode2 size={12} />
              <span>{t("当前节点配置 YAML", "Current YAML config")}</span>
            </button>
          </div>
          {detail && (
            <span className="source-kind-pill">
              {detail.remote
                ? t("在线订阅", "Subscription URL")
                : t("本地配置", "Local config")}
            </span>
          )}
        </div>

        {detailQuery.isLoading ? (
          <div className="callout-box">
            <Loader2 size={14} className="spin" />
            <span>{t("正在读取当前订阅配置…", "Loading configuration…")}</span>
          </div>
        ) : detailQuery.isError ? (
          <div className="inline-error" role="alert">
            {detailQuery.error.message}
          </div>
        ) : tab === "edit" ? (
          <form
            className="modal-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit(false);
            }}
          >
            <div className="source-edit-grid">
              <label className="field">
                <span>{t("来源名称", "Source name")}</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder={t("例如：我的订阅", "e.g. My subscription")}
                />
              </label>

              <div className="field">
                <span>{t("配置来源方式", "Source type")}</span>
                <div className="segmented-control two-cols">
                  <button
                    type="button"
                    className={mode === "url" ? "active" : ""}
                    onClick={() => setMode("url")}
                  >
                    {t("在线订阅链接", "Subscription URL")}
                  </button>
                  <button
                    type="button"
                    className={mode === "content" ? "active" : ""}
                    onClick={() => setMode("content")}
                  >
                    {t("本地 YAML / 节点链接", "YAML / Node URI")}
                  </button>
                </div>
              </div>
            </div>

            {mode === "url" ? (
              <div className="field">
                <div className="field-label-row">
                  <label htmlFor={urlInputId}>
                    {t("订阅链接", "Subscription URL")}
                  </label>
                  {url && (
                    <CopyButton
                      value={url}
                      label={t("复制链接", "Copy URL")}
                      feedback={t("已复制订阅链接", "Subscription URL copied")}
                    />
                  )}
                </div>
                <input
                  id={urlInputId}
                  className="mono"
                  type="url"
                  value={url}
                  onChange={(e) => setURL(e.target.value)}
                  required
                  placeholder="https://…"
                  autoComplete="off"
                />
              </div>
            ) : (
              <div className="field">
                <div className="field-label-row">
                  <label htmlFor={contentInputId}>
                    {t(
                      "节点配置内容（Clash YAML 或节点链接）",
                      "Node configuration (Clash YAML or Node URI)",
                    )}
                  </label>
                  {content && (
                    <CopyButton
                      value={content}
                      label={t("复制配置", "Copy config")}
                      feedback={t("已复制配置内容", "Configuration copied")}
                    />
                  )}
                </div>
                <textarea
                  id={contentInputId}
                  className="mono source-yaml-editor"
                  rows={10}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                  spellCheck={false}
                  placeholder={"proxies:\n  - name: …"}
                />
                <label className="file-drop">
                  <Upload size={14} />
                  {t(
                    "导入本地文件覆盖上方内容 (.yaml / .yml)",
                    "Load from local file (.yaml / .yml)",
                  )}
                  <input
                    type="file"
                    accept=".yaml,.yml,.txt"
                    onChange={(e) => loadFile(e.target.files?.[0])}
                  />
                </label>
              </div>
            )}

            <label className="field">
              <span>
                {t(
                  "排除节点名称（正则表达式，可选）",
                  "Exclude node names (regex, optional)",
                )}
              </span>
              <input
                className="mono"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder={t(
                  "例如：剩余流量|套餐到期|官网",
                  "e.g. Expired|Traffic|Website",
                )}
              />
            </label>

            <div className="callout-box">
              <ShieldCheck size={15} />
              <span>
                {t(
                  "修改来源名称会自动同步默认出口与多账号出口绑定，未变更节点保留延迟和 AGY 验证结果。",
                  "Renaming updates default & multi-account bindings automatically; unchanged nodes retain latency and AGY verification status.",
                )}
              </span>
            </div>

            <div className="modal-actions">
              <button type="button" className="button" onClick={onClose}>
                {t("取消", "Cancel")}
              </button>
              {mode === "url" ? (
                <>
                  <button
                    type="submit"
                    className="button"
                    disabled={busy || !name.trim() || !url.trim()}
                  >
                    {busy ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    {t("仅保存配置", "Save settings")}
                  </button>
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy || !name.trim() || !url.trim()}
                    onClick={() => void handleSubmit(true)}
                  >
                    {busy ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    {t("保存并拉取更新", "Save & refresh")}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  className="button primary"
                  disabled={busy || !name.trim() || !content.trim()}
                >
                  {busy ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Save size={14} />
                  )}
                  {t("保存并应用配置", "Save & apply")}
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="source-yaml-view">
            {detail?.url && (
              <div className="source-config-summary">
                <div className="source-summary-item">
                  <span className="source-summary-label">
                    {t("订阅链接", "Subscription URL")}
                  </span>
                  <div className="source-summary-val-row">
                    <code className="mono source-url-code">{detail.url}</code>
                    <CopyButton
                      value={detail.url}
                      label={t("复制", "Copy")}
                      feedback={t("已复制订阅链接", "Subscription URL copied")}
                    />
                  </div>
                </div>
                {detail.exclude_pattern && (
                  <div className="source-summary-item">
                    <span className="source-summary-label">
                      {t("排除正则", "Exclude regex")}
                    </span>
                    <code className="mono">{detail.exclude_pattern}</code>
                  </div>
                )}
              </div>
            )}

            <div className="yaml-viewer-card">
              <div className="yaml-viewer-head">
                <span className="yaml-viewer-meta tabular">
                  <FileCode2 size={13} aria-hidden="true" />
                  {t(
                    `已解析 ${detail?.count ?? 0} 个节点 · ${yamlLines} 行 YAML`,
                    `${detail?.count ?? 0} nodes · ${yamlLines} lines YAML`,
                  )}
                </span>
                <div className="yaml-viewer-actions">
                  {yamlText && (
                    <>
                      <CopyButton
                        value={yamlText}
                        label={t("复制 YAML", "Copy YAML")}
                        feedback={t(
                          "已复制当前订阅 YAML 配置",
                          "Subscription YAML copied",
                        )}
                      />
                      <button
                        type="button"
                        className="copy-chip"
                        onClick={downloadYAML}
                      >
                        <Download size={12} />
                        <span>{t("下载 .yaml", "Download")}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              <pre className="yaml-viewer-code mono">
                {yamlText || t("# 当前订阅下暂无节点", "# No nodes stored")}
              </pre>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => setTab("edit")}
              >
                <SlidersHorizontal size={13} />
                {t("去编辑此订阅", "Edit subscription")}
              </button>
              <button
                type="button"
                className="button primary"
                onClick={onClose}
              >
                {t("关闭", "Close")}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
