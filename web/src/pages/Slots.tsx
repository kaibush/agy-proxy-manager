import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, Shuffle, Trash2 } from "lucide-react";
import { api, post, type ProfileStatus } from "../api";
import { useApp } from "../context";

interface Slot {
  name: string;
  port: number;
  node: string;
}

export function Slots() {
  const { t, nodes, act, busy } = useApp();
  const query = useQuery({
    queryKey: ["slots"],
    queryFn: () => api<Slot[]>("/slots"),
  });
  const statusQuery = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    staleTime: 5000,
  });
  const emailByName = new Map(
    (statusQuery.data ?? [])
      .filter((p) => p.account_email)
      .map((p) => [p.name, p.account_email!]),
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
              "每个出口独立绑定节点，切换节点无需重启；增删或修改端口将重载监听配置。",
              "Each endpoint binds an independent node. Switching nodes is live; port edits reload listeners.",
            )}
          </p>
        </div>
      </div>

      <div className="panel-card">
        {query.error && (
          <div className="inline-error" role="alert" style={{ margin: 16 }}>
            {query.error.message}
          </div>
        )}

        {rows.length > 0 && (
          <div className="slots-list">
            {rows.map((slot, i) => (
              <div key={i} className="slot-row">
                <label className="field">
                  <span>{t("名称", "Name")}</span>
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
                  <span className="slot-label-row">
                    <span>{t("独立节点", "Selected node")}</span>
                    {emailByName.get(slot.name) && (
                      <span
                        className="slot-account-hint mono"
                        title={emailByName.get(slot.name)}
                      >
                        {emailByName.get(slot.name)}
                      </span>
                    )}
                  </span>
                  <select
                    value={slot.node}
                    onChange={(e) => change(i, { node: e.target.value })}
                  >
                    <option value="">
                      {t("未分配（拒绝连接）", "Unassigned (reject)")}
                    </option>
                    {slot.node && !nodes.some((n) => n.key === slot.node) && (
                      <option value={slot.node}>
                        {t("节点已移除，请重新分配", "Node removed; reassign")}
                      </option>
                    )}
                    {nodes.map((n) => (
                      <option key={n.id} value={n.key}>
                        {n.status === "verified" ? "✓ " : ""}
                        {n.key}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="slot-remove-col">
                  <button
                    className="button small danger"
                    disabled={busy}
                    onClick={() => setDraft(rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={13} />
                    {t("删除出口", "Remove endpoint")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="slots-bar">
          <div className="slots-bar-left">
            <button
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
              className="button small"
              disabled={busy || draft !== null || !rows.length}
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
          </div>
          <button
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
