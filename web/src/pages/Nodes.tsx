import { Stats } from "../components/Stats";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownUp,
  ArrowRight,
  Check,
  Globe2,
  Layers3,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  post,
  filterNodes,
  safeDelay,
  type Attempt,
  type ProxyNode,
} from "../api";
import { useApp, timeLabel, statusLabel } from "../context";
import { Badge, Empty, Modal, PageTitle } from "../components/ui";

export function Nodes() {
  const {
    t,
    nodes,
    sources,
    busy,
    act,
    submit,
    openImport,
    settings,
    lang,
    status,
  } = useApp();
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [verified, setVerified] = useState(false);
  const [ascending, setAscending] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [details, setDetails] = useState<ProxyNode | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [model, setModel] = useState(settings?.model || "");
  const [concurrency, setConcurrency] = useState(settings?.jobs || 4);
  useEffect(() => {
    setModel(settings?.model || "");
    setConcurrency(settings?.jobs || 4);
  }, [settings]);
  useEffect(() => {
    setSelected((previous) => {
      const next = new Set(
        nodes.filter((n) => previous.has(n.id)).map((n) => n.id),
      );
      return next.size === previous.size ? previous : next;
    });
  }, [nodes]);
  const deletionDisabled = busy || (status?.active_jobs || 0) > 0;
  const rows = useMemo(
    () =>
      filterNodes(nodes, search, source, verified).sort((a, b) =>
        ascending
          ? safeDelay(a.delay_ms) - safeDelay(b.delay_ms)
          : safeDelay(b.delay_ms) - safeDelay(a.delay_ms),
      ),
    [nodes, search, source, verified, ascending],
  );
  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function removeNodes(targets: ProxyNode[]) {
    if (!targets.length) return;
    let message =
      targets.length === 1
        ? t(
            `删除节点「${targets[0].name}」？`,
            `Delete node “${targets[0].name}”?`,
          )
        : t(
            `删除选中的 ${targets.length} 个节点？`,
            `Delete ${targets.length} selected nodes?`,
          );
    message +=
      "\n" +
      t(
        "订阅更新或重新导入后，这些节点可能重新出现。",
        "Updating or reimporting the subscription may restore these nodes.",
      );
    if (targets.length === nodes.length) {
      message +=
        "\n" +
        t(
          "删除后没有剩余节点，代理将停止。",
          "No nodes will remain, so the proxy will stop.",
        );
    } else if (targets.some((n) => n.selected)) {
      message +=
        "\n" +
        t(
          "当前节点将被删除，代理将切换到剩余节点。",
          "The current exit will be deleted and replaced with a remaining node.",
        );
    }
    if (!window.confirm(message)) return;
    const ids = new Set(targets.map((n) => n.id));
    if (
      await act(
        () =>
          targets.length === 1
            ? api(`/nodes/${encodeURIComponent(targets[0].id)}`, {
                method: "DELETE",
              })
            : api("/nodes", {
                method: "DELETE",
                body: JSON.stringify({ ids: [...ids] }),
              }),
        t("节点已删除", "Nodes deleted"),
      )
    ) {
      setSelected(
        (previous) => new Set([...previous].filter((id) => !ids.has(id))),
      );
      setDetails((previous) =>
        previous && ids.has(previous.id) ? null : previous,
      );
    }
  }
  return (
    <>
      <PageTitle
        title={t("代理节点", "Proxy nodes")}
        description={t(
          "找到低延迟、真正可用的出口。所有节点都可以独立验证。",
          "Find a low-latency exit that really works. Verify every node independently.",
        )}
      >
        <button
          className="button"
          disabled={busy || !nodes.length}
          onClick={() => submit("probe")}
        >
          <RefreshCw size={16} />
          {t("全部测速", "Measure all")}
        </button>
        <button
          className="button primary"
          disabled={busy || !nodes.length}
          onClick={() => setTestOpen(true)}
        >
          <Play size={16} />
          {t("验证节点", "Verify nodes")}
        </button>
      </PageTitle>
      <Stats />
      <section className="panel nodes-panel">
        <div className="table-toolbar">
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label={t("搜索节点", "Search nodes")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                "搜索节点名称或订阅…",
                "Search nodes or subscriptions…",
              )}
            />
            {search && (
              <button
                className="icon-button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="table-filters">
            <select
              aria-label={t("筛选订阅", "Filter subscription")}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">{t("全部订阅", "All subscriptions")}</option>
              {sources.map((s) => (
                <option key={s.id}>{s.name}</option>
              ))}
            </select>
            <button
              className={`button small ${verified ? "selected" : ""}`}
              onClick={() => setVerified(!verified)}
            >
              <ShieldCheck size={15} />
              {t("仅可用", "Verified only")}
            </button>
          </div>
        </div>
        {selected.size > 0 && (
          <div className="bulk-bar">
            <span>
              {t(
                `已选择 ${selected.size} 个节点`,
                `${selected.size} nodes selected`,
              )}
            </span>
            <button
              className="text-link"
              disabled={busy}
              onClick={() => submit("probe", [...selected])}
            >
              {t("测速", "Measure")}
            </button>
            <button
              className="text-link"
              disabled={busy}
              onClick={() => submit("test", [...selected])}
            >
              {t("验证", "Verify")}
            </button>
            <button
              className="button small danger"
              disabled={deletionDisabled}
              title={
                deletionDisabled && !busy
                  ? t(
                      "请等待测试任务结束后删除",
                      "Wait for active tasks to finish before deleting",
                    )
                  : undefined
              }
              onClick={() =>
                removeNodes(nodes.filter((n) => selected.has(n.id)))
              }
            >
              <Trash2 size={14} />
              {t("删除所选", "Delete selected")}
            </button>
            <button
              className="icon-button"
              aria-label="Clear selection"
              onClick={() => setSelected(new Set())}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th className="checkbox-cell">
                  <input
                    type="checkbox"
                    aria-label={t("选择所有可见节点", "Select visible nodes")}
                    checked={
                      rows.length > 0 && rows.every((n) => selected.has(n.id))
                    }
                    onChange={() =>
                      setSelected(
                        rows.every((n) => selected.has(n.id))
                          ? new Set()
                          : new Set(rows.map((n) => n.id)),
                      )
                    }
                  />
                </th>
                <th>{t("节点", "Node")}</th>
                <th>{t("订阅来源", "Subscription")}</th>
                <th>
                  <button
                    className="sort-button"
                    onClick={() => setAscending(!ascending)}
                  >
                    {t("连接延迟", "Latency")}
                    <ArrowDownUp size={14} />
                  </button>
                </th>
                <th>{t("AGY 验证", "AGY verification")}</th>
                <th>{t("操作", "Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((node) => (
                <tr
                  key={node.id}
                  className={node.selected ? "current-row" : ""}
                >
                  <td className="checkbox-cell">
                    <input
                      aria-label={`${t("选择", "Select")} ${node.name}`}
                      type="checkbox"
                      checked={selected.has(node.id)}
                      onChange={() => toggle(node.id)}
                    />
                  </td>
                  <td>
                    <div className="node-cell">
                      <span className="node-emblem">
                        <Globe2 size={18} />
                      </span>
                      <div>
                        <button
                          className="node-name"
                          onClick={() => setDetails(node)}
                        >
                          {node.name}
                        </button>
                        <small>
                          {node.selected && (
                            <span className="current-label">
                              <span className="online-dot" />
                              {t("当前使用", "Current exit")}
                            </span>
                          )}
                          <code>{node.id}</code>
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="source-label">
                      <Layers3 size={13} />
                      {node.subscription}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`delay ${node.delay_ms && node.delay_ms < 500 ? "good" : node.delay_ms && node.delay_ms > 2000 ? "slow" : ""}`}
                    >
                      {node.delay_ms || "—"}
                      <small>{node.delay_ms ? "ms" : ""}</small>
                    </span>
                  </td>
                  <td>
                    <Badge status={node.status} />
                    <small className="check-date">
                      {timeLabel(node.checked_at, lang)}
                    </small>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        className="icon-button"
                        title={t("验证此节点", "Verify this node")}
                        disabled={busy}
                        onClick={() => submit("test", [node.id])}
                      >
                        <Activity size={16} />
                      </button>
                      <button
                        className={`button small ${node.selected ? "selected" : ""}`}
                        disabled={busy || node.selected}
                        onClick={() =>
                          act(
                            () => post(`/nodes/${node.id}/select`),
                            t("节点已切换并保存", "Node switched and saved"),
                          )
                        }
                      >
                        {node.selected ? (
                          <Check size={14} />
                        ) : (
                          <ArrowRight size={14} />
                        )}{" "}
                        {node.selected
                          ? t("已连接", "Connected")
                          : t("连接", "Connect")}
                      </button>
                      <button
                        className="button small danger"
                        aria-label={t(
                          `删除节点 ${node.name}`,
                          `Delete node ${node.name}`,
                        )}
                        title={
                          deletionDisabled && !busy
                            ? t(
                                "请等待测试任务结束后删除",
                                "Wait for active tasks to finish before deleting",
                              )
                            : undefined
                        }
                        disabled={deletionDisabled}
                        onClick={() => removeNodes([node])}
                      >
                        <Trash2 size={14} />
                        {t("删除", "Delete")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && (
          <Empty
            title={
              nodes.length
                ? t("没有匹配的节点", "No matching nodes")
                : t("先导入一个订阅", "Import your first subscription")
            }
            description={
              nodes.length
                ? t(
                    "尝试其他搜索词或筛选条件。",
                    "Try a different search or filter.",
                  )
                : t(
                    "支持订阅链接、Clash YAML 和单节点链接。",
                    "Subscription URLs, Clash YAML and node URIs are supported.",
                  )
            }
          >
            <button className="button" onClick={openImport}>
              <Plus size={16} />
              {t("导入订阅", "Import subscription")}
            </button>
          </Empty>
        )}
        <div className="table-footer">
          <span>
            {t(
              `显示 ${rows.length} / ${nodes.length} 个节点`,
              `${rows.length} of ${nodes.length} nodes`,
            )}
          </span>
          <span>
            <ShieldCheck size={14} />
            {t(
              "实测验证 · 并发隔离 · 当前连接不受影响",
              "Real checks · Isolated workers · Active exit unchanged",
            )}
          </span>
        </div>
      </section>
      {details && (
        <NodeDetails
          node={details}
          onClose={() => setDetails(null)}
          onDelete={() => removeNodes([details])}
          deletionDisabled={deletionDisabled}
        />
      )}{" "}
      {testOpen && (
        <Modal
          title={t("验证 AGY 节点", "Verify AGY nodes")}
          description={t(
            "每个可用节点将连续发送两次 hi。测试不会切换当前代理。",
            "Each verified node must pass two hi requests. The active proxy stays unchanged.",
          )}
          onClose={() => setTestOpen(false)}
        >
          <form
            className="modal-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await submit(
                  "test",
                  selected.size ? [...selected] : [],
                  model,
                  concurrency,
                )
              )
                setTestOpen(false);
            }}
          >
            <label>
              {t("模型 ID", "Model ID")}
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                required
                placeholder="YOUR_MODEL_ID"
              />
            </label>
            <label>
              {t("并发节点数", "Concurrent nodes")}
              <select
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <div className="form-note">
              <Radio size={17} />
              {selected.size
                ? t(
                    `验证已选择的 ${selected.size} 个节点`,
                    `Verify ${selected.size} selected nodes`,
                  )
                : t(
                    `验证全部 ${nodes.length} 个节点`,
                    `Verify all ${nodes.length} nodes`,
                  )}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => setTestOpen(false)}
              >
                {t("取消", "Cancel")}
              </button>
              <button className="button primary" disabled={busy}>
                <Play size={16} />
                {t("开始验证", "Start verification")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function NodeDetails({
  node,
  onClose,
  onDelete,
  deletionDisabled,
}: {
  node: ProxyNode;
  onClose: () => void;
  onDelete: () => void;
  deletionDisabled: boolean;
}) {
  const { t, lang } = useApp();
  const details = useQuery({
    queryKey: ["node", node.id],
    queryFn: () =>
      api<{ node: ProxyNode; attempts: Attempt[] }>(`/nodes/${node.id}`),
  });
  return (
    <Modal title={node.name} description={node.subscription} onClose={onClose}>
      <div className="node-details">
        <div className="detail-grid">
          <div>
            <span>{t("验证状态", "Verification")}</span>
            <Badge status={node.status} />
          </div>
          <div>
            <span>{t("连接延迟", "Latency")}</span>
            <strong>{node.delay_ms ? `${node.delay_ms} ms` : "—"}</strong>
          </div>
          <div>
            <span>{t("测试模型", "Test model")}</span>
            <code>{node.model || "—"}</code>
          </div>
          <div>
            <span>{t("测试时间", "Checked at")}</span>
            <strong>{timeLabel(node.checked_at, lang)}</strong>
          </div>
        </div>
        {details.data?.attempts?.map((attempt, index) => (
          <div className="attempt" key={index}>
            <div>
              <strong>{t(`请求 ${index + 1}`, `Request ${index + 1}`)}</strong>
              <span>
                {attempt.ok
                  ? t("成功", "Passed")
                  : statusLabel(attempt.status, t)}{" "}
                · {attempt.seconds.toFixed(1)}s
              </span>
            </div>
            <pre>{attempt.response}</pre>
          </div>
        ))}
        {!details.data?.attempts?.length && (
          <div className="form-note">
            {t(
              "还没有请求记录。先验证此节点以获得结果。",
              "No request records yet. Verify this node to get results.",
            )}
          </div>
        )}
        <div className="modal-actions">
          <button
            className="button danger"
            disabled={deletionDisabled}
            onClick={onDelete}
          >
            <Trash2 size={16} />
            {t("删除节点", "Delete node")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
