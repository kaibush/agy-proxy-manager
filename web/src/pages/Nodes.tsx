import { NavLink } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownUp,
  FileText,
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
  type ProfileStatus,
} from "../api";
import { useApp, timeLabel, statusLabel } from "../context";
import { Badge, Empty, Modal, PageTitle, SignalMeter } from "../components/ui";
import { Stats } from "../components/Stats";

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
  const profiles = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    refetchInterval: 5000,
  });
  const [exitFilter, setExitFilter] = useState("");
  const switchNode = (node: ProxyNode, target: string) => {
    const name =
      target === "default"
        ? t("默认出口", "Default endpoint")
        : target.slice(5);
    return act(
      () =>
        target === "default"
          ? post(`/nodes/${node.id}/select`)
          : post(`/slots/${encodeURIComponent(name)}/select`, {
              node: node.key,
            }),
      t(`${name} 已切换到 ${node.name}`, `${name} switched to ${node.name}`),
    );
  };
  const accountBindings = (node: ProxyNode) =>
    (profiles.isError ? [] : profiles.data || []).filter((p) =>
      p.controller_available
        ? p.current_node === node.key
        : p.node === node.key,
    );
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [verified, setVerified] = useState(false);
  const [ascending, setAscending] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [details, setDetails] = useState<ProxyNode | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testProfiles, setTestProfiles] = useState<string[] | null>(null);
  const chosenProfiles =
    testProfiles ??
    (profiles.data?.find((p) => p.credential === "present")
      ? [profiles.data.find((p) => p.credential === "present")!.name]
      : []);
  async function submitVerification() {
    const accounts = profiles.data?.length ? chosenProfiles : [""];
    if (!accounts.length) return false;
    const completed: string[] = [];
    return act(
      async () => {
        for (const profile of accounts) {
          try {
            await post("/jobs", {
              type: "test",
              ids: selected.size ? [...selected] : [],
              source_id: selected.size ? 0 : testSourceId,
              model,
              concurrency,
              profile,
            });
            completed.push(profile);
          } catch (error) {
            setTestProfiles(accounts.filter((p) => !completed.includes(p)));
            throw new Error(
              t(
                `已提交：${completed.join("、") || "无"}；${profile} 提交失败：`,
                `Submitted: ${completed.join(", ") || "none"}; ${profile} failed: `,
              ) + (error as Error).message,
            );
          }
        }
      },
      t(
        `已提交 ${accounts.length} 个账号验证任务`,
        `Submitted ${accounts.length} account verification jobs`,
      ),
    );
  }
  const [testSourceId, setTestSourceId] = useState<number>(0);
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
      filterNodes(nodes, search, source, verified)
        .filter(
          (n) =>
            !exitFilter ||
            (exitFilter === "default"
              ? n.selected
              : accountBindings(n).some((p) => p.name === exitFilter)),
        )
        .sort((a, b) =>
          ascending
            ? safeDelay(a.delay_ms) - safeDelay(b.delay_ms)
            : safeDelay(b.delay_ms) - safeDelay(a.delay_ms),
        ),
    [
      nodes,
      search,
      source,
      verified,
      ascending,
      exitFilter,
      profiles.data,
      profiles.isError,
    ],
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
          "默认出口节点将被删除，默认代理将切换到剩余节点。",
          "The current exit will be deleted and replaced with a remaining node.",
        );
    }
    const affected = (profiles.data || []).filter((p) =>
      targets.some((n) => p.node === n.key || p.current_node === n.key),
    );
    if (affected.length)
      message +=
        "\n" +
        t(
          `受影响账号：${affected.map((p) => p.name).join("、")}。删除绑定节点后，这些出口可能拒绝连接，需要重新分配。`,
          `Affected accounts: ${affected.map((p) => p.name).join(", ")}. These endpoints may reject connections until reassigned.`,
        );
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
          "筛选低延迟且通过真实 AGY 请求验证的出口节点。",
          "Filter low-latency exits that passed real AGY verification.",
        )}
      >
        <button
          className="button"
          disabled={busy || !nodes.length}
          onClick={() => submit("probe")}
        >
          <RefreshCw size={15} />
          {t("全部测速", "Measure all")}
        </button>
        <button
          className="button primary"
          disabled={busy || !nodes.length}
          onClick={() => setTestOpen(true)}
        >
          <Play size={15} />
          {t("验证节点", "Verify nodes")}
        </button>
      </PageTitle>

      <Stats />
      {profiles.isError && (
        <div className="inline-error" role="alert" style={{ marginBottom: 14 }}>
          {t(
            "账号出口状态读取失败，当前无法判断账号绑定。",
            "Account endpoint status unavailable; bindings cannot be determined.",
          )}
        </div>
      )}

      <section className="panel-card table-card">
        <div className="toolbar">
          <div className="search-field">
            <Search size={15} />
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

          <div className="filter-cluster">
            <select
              className="select-control"
              aria-label={t("筛选使用出口", "Filter endpoint")}
              value={exitFilter}
              onChange={(e) => setExitFilter(e.target.value)}
            >
              <option value="">{t("全部出口", "All endpoints")}</option>
              <option value="default">
                {t("默认出口", "Default endpoint")} · {status?.port || 7900}
              </option>
              {(profiles.data || []).map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} · {p.port}
                  {p.account_email ? ` (${p.account_email})` : ""}
                </option>
              ))}
            </select>
            <select
              className="select-control"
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
              <ShieldCheck size={14} />
              {t("仅可用", "Verified only")}
            </button>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="bulk-dock">
            <span className="bulk-count">
              {t(
                `已选择 ${selected.size} 个节点`,
                `${selected.size} nodes selected`,
              )}
            </span>
            <div className="bulk-actions">
              <button
                className="bulk-link"
                disabled={busy}
                onClick={() => submit("probe", [...selected])}
              >
                {t("测速", "Measure")}
              </button>
              <button
                className="bulk-link"
                disabled={busy}
                onClick={() => submit("test", [...selected])}
              >
                {t("验证", "Verify")}
              </button>
              <button
                className="button small danger-solid"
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
                <Trash2 size={13} />
                {t("删除所选", "Delete selected")}
              </button>
              <button
                className="icon-button bulk-close"
                aria-label="Clear selection"
                onClick={() => setSelected(new Set())}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="col-check">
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
                <th>{t("使用出口", "Endpoints")}</th>
                <th>{t("订阅来源", "Subscription")}</th>
                <th>
                  <button
                    className="sort-trigger"
                    onClick={() => setAscending(!ascending)}
                  >
                    {t("连接延迟", "Latency")}
                    <ArrowDownUp size={13} />
                  </button>
                </th>
                <th>{t("AGY 验证", "AGY verification")}</th>
                <th className="col-actions">{t("操作", "Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((node) => (
                <tr
                  key={node.id}
                  className={
                    node.selected || accountBindings(node).length
                      ? "is-current"
                      : ""
                  }
                >
                  <td className="col-check">
                    <input
                      aria-label={`${t("选择", "Select")} ${node.name}`}
                      type="checkbox"
                      checked={selected.has(node.id)}
                      onChange={() => toggle(node.id)}
                    />
                  </td>
                  <td>
                    <div className="node-primary">
                      <button
                        className="node-trigger"
                        onClick={() => setDetails(node)}
                      >
                        {node.name}
                      </button>
                      <div className="node-subline">
                        <code className="mono">{node.id}</code>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="node-endpoints">
                      {node.selected && (
                        <span className="active-tag">
                          {t("默认出口", "Default endpoint")} ·{" "}
                          {status?.port || 7900}
                          {!status?.running
                            ? t("（已停止）", " (stopped)")
                            : ""}
                        </span>
                      )}
                      {accountBindings(node).map((p) => (
                        <NavLink
                          key={p.name}
                          to="/profiles"
                          className="active-tag"
                          title={
                            p.account_email
                              ? `${p.account_email} · ${t("查看账号状态与修改出口", "View account status and edit endpoint")}`
                              : t(
                                  "查看账号状态与修改出口",
                                  "View account status and edit endpoint",
                                )
                          }
                        >
                          {p.name} · {p.port}
                          {!p.controller_available
                            ? t(
                                "（已配置，状态未知）",
                                " (configured, status unknown)",
                              )
                            : !p.listening
                              ? t("（未监听）", " (not listening)")
                              : ""}
                        </NavLink>
                      ))}
                      {!node.selected && !accountBindings(node).length && (
                        <span>
                          {profiles.isPending || profiles.isError
                            ? t("状态未知", "Unknown")
                            : t("未绑定", "Unassigned")}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="source-pill">
                      <Layers3 size={12} />
                      {node.subscription}
                    </span>
                  </td>
                  <td>
                    <div className="latency-cell">
                      <SignalMeter delay={node.delay_ms} />
                      <span
                        className={`delay-readout mono ${node.delay_ms && node.delay_ms < 500 ? "good" : node.delay_ms && node.delay_ms > 2000 ? "slow" : ""}`}
                      >
                        {node.delay_ms ?? "—"}
                        {node.delay_ms ? <small>ms</small> : null}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="verify-cell">
                      <Badge status={node.status} />
                      <small>
                        {t("最近验证账号", "Last account")}:{" "}
                        {node.verified_profile ||
                          t("默认 / 历史记录", "Default / legacy")}
                      </small>
                      <small>{timeLabel(node.checked_at, lang)}</small>
                      {node.verifications?.map((v) => (
                        <small
                          key={v.profile}
                          title={`${v.model} · ${timeLabel(v.checked_at, lang)}`}
                        >
                          {v.profile || t("默认账号", "Default account")}:{" "}
                          {statusLabel(v.status, t)}
                        </small>
                      ))}
                    </div>
                  </td>
                  <td className="col-actions">
                    <div className="row-actions">
                      <button
                        className="icon-button"
                        title={t("查看验证详情", "View verification details")}
                        aria-label={t(
                          `查看详情 ${node.name}`,
                          `View details ${node.name}`,
                        )}
                        onClick={() => setDetails(node)}
                      >
                        <FileText size={15} />
                      </button>
                      <button
                        className="icon-button"
                        title={t("验证此节点", "Verify this node")}
                        aria-label={t("验证此节点", "Verify this node")}
                        disabled={busy}
                        onClick={() => {
                          setSelected(new Set([node.id]));
                          setTestOpen(true);
                        }}
                      >
                        <Activity size={15} />
                      </button>
                      <select
                        className="select-control node-assign"
                        aria-label={t(
                          `将 ${node.name} 分配给出口`,
                          `Assign ${node.name} to endpoint`,
                        )}
                        value=""
                        disabled={
                          busy || profiles.isPending || profiles.isError
                        }
                        onChange={(e) => {
                          if (e.target.value)
                            void switchNode(node, e.target.value);
                        }}
                      >
                        <option value="" disabled>
                          {t("分配给出口…", "Assign to endpoint…")}
                        </option>
                        {(profiles.data || []).map((p) => {
                          const assigned =
                            p.controller_available &&
                            p.current_node === node.key &&
                            p.node === node.key;
                          return (
                            <option
                              key={p.name}
                              value={`slot:${p.name}`}
                              disabled={assigned}
                            >
                              {p.name} · {p.port}
                              {p.account_email ? ` (${p.account_email})` : ""}
                              {assigned ? t("（已使用）", " (assigned)") : ""}
                            </option>
                          );
                        })}
                        <option value="default" disabled={node.selected}>
                          {t("默认出口", "Default endpoint")} ·{" "}
                          {status?.port || 7900}
                          {node.selected ? t("（已使用）", " (assigned)") : ""}
                        </option>
                      </select>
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
                        <Trash2 size={13} />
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
              <Plus size={15} />
              {t("导入订阅", "Import subscription")}
            </button>
          </Empty>
        )}

        <div className="table-foot">
          <span>
            {t(
              `显示 ${rows.length} / ${nodes.length} 个节点`,
              `${rows.length} of ${nodes.length} nodes`,
            )}
          </span>
          <span className="table-foot-note">
            <ShieldCheck size={13} />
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
      )}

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
              if (await submitVerification()) setTestOpen(false);
            }}
          >
            <fieldset className="field account-picker-fieldset">
              <legend>
                {t("验证账号（可多选）", "Verification accounts (multiple)")}
              </legend>
              <div className="account-picker-grid">
                {(profiles.data || []).map((p) => {
                  const checked = chosenProfiles.includes(p.name);
                  const disabled = p.credential !== "present" || busy;
                  return (
                    <div
                      key={p.name}
                      className={`account-picker-pill ${checked ? "is-checked" : ""} ${disabled ? "is-disabled" : ""}`}
                      title={p.account_email || undefined}
                    >
                      <label className="account-picker-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={(e) =>
                            setTestProfiles(
                              e.target.checked
                                ? [...chosenProfiles, p.name]
                                : chosenProfiles.filter(
                                    (name) => name !== p.name,
                                  ),
                            )
                          }
                        />
                        <span>
                          {p.name}
                          {p.credential !== "present"
                            ? t("（请先登录）", " (sign in first)")
                            : ""}
                        </span>
                      </label>
                      {p.account_email && (
                        <span className="account-email-hint mono">
                          {p.account_email}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {profiles.data?.length === 0 && (
                <small>
                  {t("使用管理器默认账号", "Uses manager default account")}
                </small>
              )}
              {profiles.isError && (
                <small role="alert">
                  {t("无法读取账号，请重试", "Cannot load accounts; retry")}
                </small>
              )}
              <small>
                {t(
                  "每个账号分别创建任务，使用各自凭据；结果按账号保存。模型 ID 需对所选账号可用，节点验证不会切换日常出口。",
                  "Each account gets its own task and credentials. Results are saved per account. Choose a model available to the selected accounts; verification leaves normal exits unchanged.",
                )}
              </small>
            </fieldset>
            {selected.size === 0 && sources.length > 0 && (
              <label className="field">
                <span>{t("目标订阅", "Target subscription")}</span>
                <select
                  value={testSourceId}
                  onChange={(e) => setTestSourceId(Number(e.target.value))}
                >
                  <option value={0}>
                    {t(
                      `全部订阅（${sources.length} 个订阅 · ${nodes.length} 个节点）`,
                      `All subscriptions (${sources.length} sources · ${nodes.length} nodes)`,
                    )}
                  </option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.count} {t("个节点", "nodes")})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>{t("模型 ID", "Model ID")}</span>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                required
                placeholder="YOUR_MODEL_ID"
              />
            </label>
            <label className="field">
              <span>{t("并发节点数", "Concurrent nodes")}</span>
              <select
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <div className="callout-box">
              <Radio size={15} />
              <span>
                {selected.size
                  ? t(
                      `将验证已选择的 ${selected.size} 个节点（涉及 ${[...new Set(nodes.filter((n) => selected.has(n.id)).map((n) => n.subscription))].join("、")}）`,
                      `Verify ${selected.size} selected nodes (${[...new Set(nodes.filter((n) => selected.has(n.id)).map((n) => n.subscription))].join(", ")})`,
                    )
                  : testSourceId
                    ? (() => {
                        const s = sources.find((x) => x.id === testSourceId);
                        return t(
                          `仅验证订阅「${s?.name || ""}」的 ${s?.count || 0} 个节点`,
                          `Verify ${s?.count || 0} nodes from “${s?.name || ""}”`,
                        );
                      })()
                    : t(
                        `将验证全部 ${nodes.length} 个节点（${sources.map((s) => s.name).join("、")}）`,
                        `Verify all ${nodes.length} nodes (${sources.map((s) => s.name).join(", ")})`,
                      )}
              </span>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => setTestOpen(false)}
              >
                {t("取消", "Cancel")}
              </button>
              <button
                className="button primary"
                disabled={
                  busy ||
                  profiles.isPending ||
                  profiles.isError ||
                  (!!profiles.data?.length && !chosenProfiles.length)
                }
              >
                <Play size={14} />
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
      <div className="diagnostic-sheet">
        <div className="spec-grid">
          <div className="spec-cell">
            <span className="spec-label">{t("验证状态", "Verification")}</span>
            <Badge status={node.status} />
          </div>
          <div className="spec-cell">
            <span className="spec-label">{t("连接延迟", "Latency")}</span>
            <strong className="mono">
              {node.delay_ms ? `${node.delay_ms} ms` : "—"}
            </strong>
          </div>
          <div className="spec-cell">
            <span className="spec-label">{t("测试模型", "Test model")}</span>
            <code className="mono">{node.model || "—"}</code>
          </div>
          <div className="spec-cell">
            <span className="spec-label">{t("测试时间", "Checked at")}</span>
            <strong>{timeLabel(node.checked_at, lang)}</strong>
          </div>
        </div>

        <div className="trace-list">
          {details.data?.attempts?.map((attempt, index) => (
            <div
              className={`trace-block ${attempt.ok ? "ok" : "fail"}`}
              key={index}
            >
              <div className="trace-head">
                <strong>
                  {t(`请求 ${index + 1}`, `Request ${index + 1}`)}
                </strong>
                <span className="mono">
                  {attempt.ok
                    ? t("成功", "Passed")
                    : statusLabel(attempt.status, t)}{" "}
                  · {attempt.seconds.toFixed(1)}s
                </span>
              </div>
              <pre className="mono">{attempt.response}</pre>
            </div>
          ))}
          {!details.data?.attempts?.length && (
            <div className="callout-box">
              <span>
                {t(
                  "还没有请求记录。先验证此节点以获得结果。",
                  "No request records yet. Verify this node to get results.",
                )}
              </span>
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button
            className="button danger"
            disabled={deletionDisabled}
            onClick={onDelete}
          >
            <Trash2 size={14} />
            {t("删除节点", "Delete node")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
