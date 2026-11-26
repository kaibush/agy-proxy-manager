import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import {
  AlertTriangle,
  Check,
  ChevronsUpDown,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { detectRegion, protocolLabel, type ProxyNode } from "../../api";
import { useApp } from "../../context";
import { SignalMeter } from "../ui";

export interface NodeComboboxProps {
  value: string;
  onChange: (nextKey: string) => void;
  nodes: ProxyNode[];
  boundNode?: ProxyNode;
  occupiedBy: Map<string, string[]>;
  ariaLabel: string;
  ariaLabelledBy?: string;
}

interface ComboboxOption {
  key: string;
  kind: "empty" | "warning" | "node";
  node?: ProxyNode;
  warningText?: string;
}

export function NodeCombobox({
  value,
  onChange,
  nodes,
  boundNode,
  occupiedBy,
  ariaLabel,
  ariaLabelledBy,
}: NodeComboboxProps) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [subFilter, setSubFilter] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const isBoundVerified = boundNode?.status === "verified";

  const subscriptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of nodes) {
      if (!n.subscription) continue;
      counts.set(n.subscription, (counts.get(n.subscription) || 0) + 1);
    }
    return [...counts.entries()];
  }, [nodes]);

  const hasOccupied = useMemo(
    () => nodes.some((n) => (occupiedBy.get(n.key)?.length || 0) > 0),
    [nodes, occupiedBy],
  );

  const filteredNodes = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    return nodes.filter((n) => {
      if (subFilter && n.subscription !== subFilter) return false;
      if (onlyFree && (occupiedBy.get(n.key)?.length || 0) > 0) return false;
      if (tokens.length === 0) return true;

      const region = detectRegion(n.name);
      const proto = protocolLabel(n.protocol);
      const users = occupiedBy.get(n.key) || [];
      const delayStr = n.delay_ms
        ? `${n.delay_ms}ms ${n.delay_ms} ms`
        : "未测速 unprobed";
      const haystack = [
        n.name,
        n.key,
        n.subscription,
        n.protocol || "",
        proto,
        region?.zh || "",
        region?.en || "",
        region?.code || "",
        delayStr,
        ...users,
      ]
        .join(" ")
        .toLowerCase();

      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [nodes, query, subFilter, onlyFree, occupiedBy]);

  const options = useMemo<ComboboxOption[]>(() => {
    const list: ComboboxOption[] = [];
    const q = query.trim().toLowerCase();
    const showEmpty =
      (!q && !subFilter && !onlyFree) ||
      (q !== "" &&
        ("未分配 拒绝连接 unassigned reject none clear".includes(q) ||
          "未分配（拒绝连接）".includes(q)));

    if (showEmpty) {
      list.push({ key: "", kind: "empty" });
    }

    if (value && !boundNode && !q && !subFilter) {
      list.push({
        key: value,
        kind: "warning",
        warningText: t(`节点已移除：${value}`, `Removed node: ${value}`),
      });
    } else if (value && boundNode && !isBoundVerified && !q && !subFilter) {
      list.push({
        key: value,
        kind: "warning",
        warningText: t(
          `当前未通过验证：${boundNode.key}`,
          `Unverified: ${boundNode.key}`,
        ),
      });
    }

    for (const n of filteredNodes) {
      list.push({ key: n.key, kind: "node", node: n });
    }
    return list;
  }, [
    value,
    boundNode,
    isBoundVerified,
    filteredNodes,
    query,
    subFilter,
    onlyFree,
    t,
  ]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSubFilter("");
    setOnlyFree(false);
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, subFilter, onlyFree]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    item?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function selectKey(nextKey: string) {
    onChange(nextKey);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = options[activeIndex];
      if (target) selectKey(target.key);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={`node-combobox-trigger ${open ? "is-open" : ""}`}
        >
          <span className="node-combobox-value">
            {!value ? (
              <span className="node-combobox-placeholder">
                {t("未分配（拒绝连接）", "Unassigned (reject)")}
              </span>
            ) : !boundNode ? (
              <span className="node-combobox-warn">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {t(`节点已移除：${value}`, `Removed node: ${value}`)}
                </span>
              </span>
            ) : !isBoundVerified ? (
              <span className="node-combobox-warn">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {t(
                    `当前未通过验证：${boundNode.key}`,
                    `Unverified: ${boundNode.key}`,
                  )}
                </span>
              </span>
            ) : (
              <>
                <span className="node-combobox-trigger-delay tabular">
                  <SignalMeter delay={boundNode.delay_ms} />
                  <span>
                    {boundNode.delay_ms
                      ? `${boundNode.delay_ms}ms`
                      : t("未测速", "—")}
                  </span>
                </span>
                <span className="node-combobox-trigger-name">
                  {boundNode.name}
                </span>
                {boundNode.subscription && (
                  <span className="node-combobox-sub-tag">
                    {boundNode.subscription}
                  </span>
                )}
              </>
            )}
          </span>
          <ChevronsUpDown
            size={14}
            className="node-combobox-chevron"
            aria-hidden="true"
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="node-combobox-popover"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <div className="node-combobox-search-bar">
            <Search
              size={14}
              className="node-combobox-search-icon"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              className="node-combobox-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t(
                "输入节点名、地区、订阅或协议过滤…",
                "Filter by node, region, source, or protocol…",
              )}
              aria-label={t("过滤节点", "Filter nodes")}
              autoComplete="off"
              spellCheck={false}
            />
            {query && (
              <button
                type="button"
                className="node-combobox-clear"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label={t("清空筛选", "Clear filter")}
              >
                <X size={13} />
              </button>
            )}
            <span className="node-combobox-count tabular">
              {filteredNodes.length}/{nodes.length}
            </span>
          </div>

          {(subscriptions.length > 1 || hasOccupied) && (
            <div className="node-combobox-chips">
              {subscriptions.length > 1 && (
                <>
                  <button
                    type="button"
                    className={`combobox-chip ${subFilter === "" ? "is-active" : ""}`}
                    onClick={() => setSubFilter("")}
                  >
                    {t("全部订阅", "All")}
                  </button>
                  {subscriptions.map(([subName, count]) => (
                    <button
                      key={subName}
                      type="button"
                      className={`combobox-chip ${subFilter === subName ? "is-active" : ""}`}
                      onClick={() =>
                        setSubFilter(subFilter === subName ? "" : subName)
                      }
                    >
                      <span>{subName}</span>
                      <span className="combobox-chip-count tabular">
                        {count}
                      </span>
                    </button>
                  ))}
                </>
              )}
              {hasOccupied && (
                <button
                  type="button"
                  className={`combobox-chip ${onlyFree ? "is-active" : ""}`}
                  onClick={() => setOnlyFree((prev) => !prev)}
                >
                  <Sparkles size={11} aria-hidden="true" />
                  <span>{t("仅看未占用", "Unused only")}</span>
                </button>
              )}
            </div>
          )}

          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            className="node-combobox-list"
          >
            {options.length === 0 ? (
              <div className="node-combobox-empty">
                <span>
                  {t("没有匹配的已验证节点", "No matching verified nodes")}
                </span>
                {(query || subFilter || onlyFree) && (
                  <button
                    type="button"
                    className="button small"
                    onClick={() => {
                      setQuery("");
                      setSubFilter("");
                      setOnlyFree(false);
                      inputRef.current?.focus();
                    }}
                  >
                    {t("重置筛选", "Reset filter")}
                  </button>
                )}
              </div>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.key === value;
                const isHighlighted = idx === activeIndex;

                if (opt.kind === "empty") {
                  return (
                    <button
                      key="__empty__"
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={idx}
                      className={`node-combobox-option is-muted ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectKey("")}
                    >
                      <span className="node-combobox-check" aria-hidden="true">
                        {isSelected && <Check size={14} />}
                      </span>
                      <span className="node-combobox-option-main">
                        <span className="node-combobox-option-name">
                          {t("未分配（拒绝连接）", "Unassigned (reject)")}
                        </span>
                      </span>
                    </button>
                  );
                }

                if (opt.kind === "warning") {
                  return (
                    <button
                      key={`__warn__${opt.key}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={idx}
                      className={`node-combobox-option is-warn ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectKey(opt.key)}
                    >
                      <span className="node-combobox-check" aria-hidden="true">
                        {isSelected && <Check size={14} />}
                      </span>
                      <span className="node-combobox-option-main">
                        <span className="node-combobox-warn">
                          <AlertTriangle size={13} aria-hidden="true" />
                          <span>{opt.warningText}</span>
                        </span>
                      </span>
                    </button>
                  );
                }

                const node = opt.node!;
                const users = occupiedBy.get(node.key) || [];
                const proto = protocolLabel(node.protocol);
                const delayTone =
                  node.delay_ms && node.delay_ms < 500
                    ? "good"
                    : node.delay_ms && node.delay_ms > 1500
                      ? "slow"
                      : "";

                return (
                  <button
                    key={node.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-option-index={idx}
                    className={`node-combobox-option ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectKey(node.key)}
                  >
                    <span className="node-combobox-check" aria-hidden="true">
                      {isSelected && <Check size={14} />}
                    </span>
                    <span className="node-combobox-option-main">
                      <span className="node-combobox-option-name">
                        {node.name}
                      </span>
                      <span className="node-combobox-option-meta">
                        {node.subscription && (
                          <span className="node-combobox-sub-tag">
                            {node.subscription}
                          </span>
                        )}
                        {proto && (
                          <span
                            className={`proto-pill mono proto-${(node.protocol || "").toLowerCase()}`}
                          >
                            {proto}
                          </span>
                        )}
                        {users.length > 0 && (
                          <span className="node-combobox-inuse">
                            {users.join(", ")} {t("使用中", "in use")}
                          </span>
                        )}
                      </span>
                    </span>
                    <span
                      className={`node-combobox-option-delay tabular ${delayTone}`}
                    >
                      <SignalMeter delay={node.delay_ms} />
                      <span>
                        {node.delay_ms
                          ? `${node.delay_ms} ms`
                          : t("未测速", "unprobed")}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
