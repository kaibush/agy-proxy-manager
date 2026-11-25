import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Compass,
  Layers3,
  Loader2,
  Moon,
  Plus,
  Search,
  Server,
  Settings,
  Sun,
  Users,
  Zap,
} from "lucide-react";
import { post, protocolLabel, safeDelay } from "../api";
import { useApp } from "../context";
import { SignalMeter } from "./ui";

export function CommandPalette({
  open,
  onClose,
  dark,
  setDark,
}: {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  setDark: (value: boolean) => void;
}) {
  const { t, nodes, act, openImport, probeNode, probingIds } = useApp();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const pages = useMemo(
    () => [
      {
        path: "/dashboard",
        label: t("工作空间总览", "Overview"),
        icon: Compass,
      },
      { path: "/nodes", label: t("代理节点", "Proxy nodes"), icon: Server },
      {
        path: "/sources",
        label: t("订阅管理", "Subscriptions"),
        icon: Layers3,
      },
      { path: "/jobs", label: t("测试任务", "Test tasks"), icon: Activity },
      { path: "/profiles", label: t("AGY 账号", "AGY accounts"), icon: Users },
      { path: "/settings", label: t("设置", "Settings"), icon: Settings },
    ],
    [t],
  );

  const q = query.trim().toLowerCase();

  const matchedPages = useMemo(
    () =>
      q
        ? pages.filter(
            (p) =>
              p.label.toLowerCase().includes(q) ||
              p.path.toLowerCase().includes(q),
          )
        : pages,
    [pages, q],
  );

  const matchedNodes = useMemo(() => {
    const list = q
      ? nodes.filter((n) =>
          `${n.name} ${n.subscription} ${n.protocol || ""}`
            .toLowerCase()
            .includes(q),
        )
      : [...nodes].sort((a, b) => {
          if (a.selected !== b.selected) return a.selected ? -1 : 1;
          if ((a.status === "verified") !== (b.status === "verified"))
            return a.status === "verified" ? -1 : 1;
          return safeDelay(a.delay_ms) - safeDelay(b.delay_ms);
        });
    return list.slice(0, 6);
  }, [nodes, q]);

  if (!open) return null;

  return (
    <div className="modal-backdrop palette-backdrop" onClick={onClose}>
      <section
        className="modal-sheet palette-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("快捷命令面板", "Command palette")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="palette-input-row">
          <Search size={16} className="palette-search-icon" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              "搜索节点、跳转页面或执行快捷操作…",
              "Search nodes, jump to pages, or run actions…",
            )}
            aria-label={t("命令搜索", "Search commands")}
          />
          <kbd className="kbd-chip">ESC</kbd>
        </div>

        <div className="palette-body">
          {matchedNodes.length > 0 && (
            <div className="palette-group">
              <div className="palette-group-title">
                {q
                  ? t("匹配节点（点击测速或切换）", "Matching nodes")
                  : t("快速测速 / 切换节点", "Quick probe & switch")}
              </div>
              {matchedNodes.map((node) => {
                const probing = probingIds.has(node.id);
                const proto = protocolLabel(node.protocol);
                return (
                  <div className="palette-node-row" key={node.id}>
                    <button
                      type="button"
                      className="palette-node-main"
                      onClick={() => void probeNode(node.id)}
                      title={t("点击立即测速", "Click to probe latency")}
                    >
                      <span className="palette-node-copy">
                        <strong>{node.name}</strong>
                        <small>
                          {node.subscription}
                          {proto ? ` · ${proto}` : ""}
                          {node.selected
                            ? ` · ${t("默认出口", "Default")}`
                            : ""}
                        </small>
                      </span>
                      <span className="palette-node-delay mono">
                        {probing ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <>
                            <SignalMeter delay={node.delay_ms} />
                            <span>
                              {node.delay_ms ? `${node.delay_ms} ms` : "—"}
                            </span>
                          </>
                        )}
                      </span>
                    </button>
                    {!node.selected && (
                      <button
                        type="button"
                        className="button small"
                        onClick={async () => {
                          await act(
                            () => post(`/nodes/${node.id}/select`),
                            t(
                              `默认出口已切换到 ${node.name}`,
                              `Default exit switched to ${node.name}`,
                            ),
                          );
                          onClose();
                        }}
                      >
                        <Zap size={12} />
                        {t("使用", "Use")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {matchedPages.length > 0 && (
            <div className="palette-group">
              <div className="palette-group-title">
                {t("页面跳转", "Navigation")}
              </div>
              {matchedPages.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    type="button"
                    className="palette-item"
                    onClick={() => {
                      navigate(item.path);
                      onClose();
                    }}
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                    <ArrowRight size={13} className="palette-arrow" />
                  </button>
                );
              })}
            </div>
          )}

          <div className="palette-group">
            <div className="palette-group-title">
              {t("快捷动作", "Quick actions")}
            </div>
            <button
              type="button"
              className="palette-item"
              onClick={() => {
                onClose();
                openImport();
              }}
            >
              <Plus size={15} />
              <span>{t("导入订阅 / 节点", "Import subscription / nodes")}</span>
              <ArrowRight size={13} className="palette-arrow" />
            </button>
            <button
              type="button"
              className="palette-item"
              onClick={() => {
                setDark(!dark);
                onClose();
              }}
            >
              {dark ? <Sun size={15} /> : <Moon size={15} />}
              <span>
                {dark
                  ? t("切换到浅色主题", "Switch to light theme")
                  : t("切换到深色主题", "Switch to dark theme")}
              </span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
