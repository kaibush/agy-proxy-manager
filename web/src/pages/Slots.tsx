import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Plus, Shuffle, Trash2, Zap } from "lucide-react";
import { api, post, safeDelay, type ProfileStatus } from "../api";
import { useApp } from "../context";
import { SignalMeter } from "../components/ui";

interface Slot {
  name: string;
  port: number;
  node: string;
}

export function Slots() {
  const {
    t,
    nodes,
    act,
    busy,
    probeNode,
    probingIds,
    flashedIds,
    probeFailedIds,
  } = useApp();
  const query = useQuery({
    queryKey: ["slots"],
    queryFn: () => api<Slot[]>("/slots"),
  });
  const statusQuery = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    staleTime: 5000,
  });

  const emailByName = useMemo(
    () =>
      new Map(
        (statusQuery.data ?? [])
          .filter((p) => p.account_email)
          .map((p) => [p.name, p.account_email!]),
      ),
    [statusQuery.data],
  );

  // Strictly only verified nodes in the selector, ordered by lowest latency first!
  const verifiedNodes = useMemo(
    () =>
      nodes
        .filter((n) => n.status === "verified")
        .sort((a, b) => safeDelay(a.delay_ms) - safeDelay(b.delay_ms)),
    [nodes],
  );

  const nodeByKey = useMemo(
    () => new Map(nodes.map((n) => [n.key, n])),
    [nodes],
  );

  const [draft, setDraft] = useState<Slot[] | null>(null);
  const rows = draft ?? query.data ?? [];
  const change = (index: number, patch: Partial<Slot>) =>
    setDraft(rows.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  const save = async () => {
    if (
      await act(
        () => api("/slots", { method: "PUT", body: JSON.stringify(rows) }),
        t("出口已应用", "Endpoints applied"),
      )
    ) {
      setDraft(null);
      await query.refetch();
    }
  };

  return (
    <section className="section-block" id="profiles-slots">
      <div className="section-bar">
        <div>
          <h2>{t("多账号出口", "Account endpoints")}</h2>
          <p>
            {t(
              "下拉菜单仅列出验证可用节点并按延迟排序；单击右侧延迟可直接实时测速。",
              "Dropdown lists verified nodes ordered by latency. Click any delay badge to probe immediately.",
            )}
          </p>
        </div>
        <span className="slot-verified-summary mono">
          {t(
            `可选已验证节点 ${verifiedNodes.length} 个`,
            `${verifiedNodes.length} verified exits ready`,
          )}
        </span>
      </div>

      <div className="panel-card">
        {query.error && (
          <div className="inline-error" role="alert" style={{ margin: 16 }}>
            {query.error.message}
          </div>
        )}

        {rows.length > 0 && (
          <div className="slots-list">
            {rows.map((slot, i) => {
              const boundNode = slot.node
                ? nodeByKey.get(slot.node)
                : undefined;
              const isBoundVerified = boundNode?.status === "verified";
              const probing = boundNode ? probingIds.has(boundNode.id) : false;
              const flashed = boundNode ? flashedIds.has(boundNode.id) : false;
              const failed = boundNode
                ? probeFailedIds.has(boundNode.id)
                : false;

              const tone = ["coral", "amber", "rose", "sky", "copper"][i % 5];
              return (
                <div key={i} className={`slot-row slot-tone-${tone}`}>
                  <label className="field">
                    <span className="slot-label-row">
                      <span>{t("名称", "Name")}</span>
                      {emailByName.get(slot.name) && (
                        <span
                          className="slot-account-hint mono"
                          title={emailByName.get(slot.name)}
                        >
                          {emailByName.get(slot.name)}
                        </span>
                      )}
                    </span>
                    <input
                      className="mono"
                      aria-label={`Slot ${i + 1} name`}
                      value={slot.name}
                      onChange={(e) => change(i, { name: e.target.value })}
                    />
                  </label>

                  <label className="field">
                    <span>{t("本地端口", "Local port")}</span>
                    <input
                      className="mono"
                      type="number"
                      min={1}
                      max={65535}
                      value={slot.port}
                      onChange={(e) =>
                        change(i, { port: Number(e.target.value) })
                      }
                    />
                  </label>

                  <label className="field slot-node-col">
                    <span>
                      {t("独立节点（仅显示验证可用）", "Verified exit node")}
                    </span>
                    <select
                      value={slot.node}
                      onChange={(e) => change(i, { node: e.target.value })}
                    >
                      <option value="">
                        {t("未分配（拒绝连接）", "Unassigned (reject)")}
                      </option>
                      {slot.node && !boundNode && (
                        <option value={slot.node}>
                          ⚠{" "}
                          {t(
                            `节点已移除：${slot.node}`,
                            `Removed node: ${slot.node}`,
                          )}
                        </option>
                      )}
                      {slot.node && boundNode && !isBoundVerified && (
                        <option value={slot.node}>
                          ⚠{" "}
                          {t(
                            `当前未通过验证：${boundNode.key}`,
                            `Unverified: ${boundNode.key}`,
                          )}
                        </option>
                      )}
                      {verifiedNodes.map((n) => {
                        const delayText = n.delay_ms
                          ? `${n.delay_ms}ms`
                          : t("未测速", "unprobed");
                        const otherUsers = rows
                          .filter(
                            (r, idx) =>
                              idx !== i && r.node === n.key && r.name.trim(),
                          )
                          .map((r) => r.name);
                        const suffix = otherUsers.length
                          ? ` [${otherUsers.join(", ")} ${t("使用中", "in use")}]`
                          : "";
                        return (
                          <option key={n.id} value={n.key}>
                            [{delayText}] {n.name} · {n.subscription}
                            {suffix}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <div className="field slot-delay-col">
                    <span>{t("出口延迟", "Latency")}</span>
                    {boundNode ? (
                      <button
                        type="button"
                        className={`slot-probe-btn mono ${probing ? "is-probing" : ""} ${flashed ? "is-flashed" : ""} ${failed ? "is-failed" : ""}`}
                        disabled={probing}
                        onClick={() => void probeNode(boundNode.id)}
                        title={t(
                          "单击立即测速此出口节点",
                          "Click to measure this exit node's latency",
                        )}
                      >
                        {probing ? (
                          <>
                            <Loader2 size={13} className="spin" />
                            <span>{t("测速中", "Probing")}</span>
                          </>
                        ) : failed ? (
                          <span className="slow">{t("超时", "Timeout")}</span>
                        ) : (
                          <>
                            <SignalMeter delay={boundNode.delay_ms} />
                            <span
                              className={
                                boundNode.delay_ms && boundNode.delay_ms < 500
                                  ? "good"
                                  : boundNode.delay_ms &&
                                      boundNode.delay_ms > 1500
                                    ? "slow"
                                    : ""
                              }
                            >
                              {boundNode.delay_ms
                                ? `${boundNode.delay_ms} ms`
                                : t("点击测速", "Probe")}
                            </span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="slot-delay-empty mono">—</span>
                    )}
                  </div>

                  <div className="slot-remove-col">
                    <button
                      type="button"
                      className="button small danger"
                      disabled={busy}
                      onClick={() => setDraft(rows.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={13} />
                      {t("删除出口", "Remove endpoint")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="slots-bar">
          <div className="slots-bar-left">
            <button
              type="button"
              className="button small"
              disabled={busy || query.isLoading || !!query.error}
              onClick={() => {
                let n = 1;
                while (
                  rows.some((s) => s.name === `agy${n}` || s.port === 7900 + n)
                )
                  n++;
                setDraft([
                  ...rows,
                  { name: `agy${n}`, port: 7900 + n, node: "" },
                ]);
              }}
            >
              <Plus size={14} />
              {t("添加出口", "Add endpoint")}
            </button>
            <button
              type="button"
              className="button small"
              disabled={
                busy ||
                draft !== null ||
                !rows.length ||
                verifiedNodes.length === 0
              }
              onClick={async () => {
                if (
                  await act(
                    () => post("/slots/assign"),
                    t(
                      "已分配不同的已验证节点",
                      "Assigned distinct verified nodes",
                    ),
                  )
                )
                  await query.refetch();
              }}
            >
              <Shuffle size={13} />
              {t("一键分配不同已验证节点", "Assign distinct verified nodes")}
            </button>
            {rows.some((r) => r.node && nodeByKey.has(r.node)) && (
              <button
                type="button"
                className="button small"
                onClick={() => {
                  const ids = [
                    ...new Set(
                      rows
                        .map((r) => nodeByKey.get(r.node)?.id)
                        .filter((id): id is string => Boolean(id)),
                    ),
                  ];
                  ids.forEach((id) => void probeNode(id));
                }}
              >
                <Zap size={13} />
                {t("测速已选出口", "Probe active exits")}
              </button>
            )}
          </div>
          <button
            type="button"
            className="button small primary"
            disabled={busy || draft === null}
            onClick={save}
          >
            <Check size={14} />
            {t("应用出口配置", "Apply endpoints")}
          </button>
        </div>
      </div>

      <p className="footnote-line">
        {t(
          "修改名称或端口后，请同步重新运行宿主机 Profile 安装脚本。",
          "After changing names or ports, rerun the host profile installer.",
        )}
      </p>
    </section>
  );
}
