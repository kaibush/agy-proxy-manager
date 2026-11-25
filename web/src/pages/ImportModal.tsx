import { useState } from "react";
import { Loader2, Plus, ShieldCheck, Upload } from "lucide-react";
import { post } from "../api";
import { useApp } from "../context";
import { Modal } from "../components/ui";

export function ImportModal({ onClose }: { onClose: () => void }) {
  const { t, act, busy } = useApp();
  const [mode, setMode] = useState<"url" | "yaml" | "uri">("url");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [url, setURL] = useState("");
  const [pattern, setPattern] = useState("");
  async function loadFile(file?: File) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return;
    setContent(await file.text());
    if (!name) setName(file.name.replace(/\.ya?ml$/i, ""));
  }
  return (
    <Modal
      title={t("导入订阅或节点", "Import a subscription or nodes")}
      description={t(
        "从链接或配置添加节点，管理器会先验证配置再应用。",
        "Add nodes from a URL or configuration. The manager validates before applying.",
      )}
      onClose={onClose}
    >
      <form
        className="modal-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act(
              () =>
                post("/sources", {
                  name,
                  url: mode === "url" ? url : "",
                  content: mode === "url" ? "" : content,
                  exclude_pattern: pattern,
                }),
              t("导入成功，节点已保存", "Imported successfully. Nodes saved."),
            )
          )
            onClose();
        }}
      >
        <div className="segmented">
          {(["url", "yaml", "uri"] as const).map((item) => (
            <button
              type="button"
              key={item}
              className={mode === item ? "active" : ""}
              onClick={() => setMode(item)}
            >
              {item === "url"
                ? t("订阅链接", "Subscription URL")
                : item === "yaml"
                  ? t("YAML 配置", "YAML config")
                  : t("节点链接", "Node URI")}
            </button>
          ))}
        </div>
        <label>
          {t("来源名称", "Source name")}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder={t("例如：我的订阅", "e.g. My subscription")}
          />
        </label>
        {mode === "url" ? (
          <label>
            {t("订阅链接", "Subscription URL")}
            <input
              type="url"
              value={url}
              onChange={(e) => setURL(e.target.value)}
              required
              placeholder="https://…"
              autoComplete="off"
            />
          </label>
        ) : (
          <label>
            {mode === "yaml"
              ? t("Clash / Mihomo 配置", "Clash / Mihomo configuration")
              : t("节点链接", "Node URI")}
            <textarea
              className="mono"
              rows={7}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              placeholder={
                mode === "yaml" ? "proxies:\n  - name: …" : "vless://…\nss://…"
              }
            />
            {mode === "yaml" && (
              <span className="file-upload">
                <Upload size={15} />
                {t("或选择配置文件", "Or choose a configuration file")}
                <input
                  type="file"
                  accept=".yaml,.yml,.txt"
                  onChange={(e) => loadFile(e.target.files?.[0])}
                />
              </span>
            )}
          </label>
        )}
        <details className="advanced">
          <summary>{t("高级选项", "Advanced options")}</summary>
          <label>
            {t("排除节点名称（正则表达式）", "Exclude node names (regex)")}
            <input
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={t(
                "用于过滤订阅公告等条目",
                "Filter announcement entries, for example",
              )}
            />
          </label>
        </details>
        <div className="form-note">
          <ShieldCheck size={17} />
          {t(
            "同名来源会被更新；无效配置不会替换现有节点。",
            "A same-name source is updated. Invalid configuration preserves existing nodes.",
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            {t("取消", "Cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}{" "}
            {t("导入并保存", "Import and save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
