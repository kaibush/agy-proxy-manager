import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  FileText,
  Loader2,
  Play,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { api, post, type Job, type JobDetail, type JobItem } from "../api";
import { useApp, active, timeLabel, statusLabel } from "../context";
import { Badge, Empty, Modal, PageTitle, SignalMeter } from "../components/ui";

export function Tasks() {
  const { t, jobs, act, busy, submit, nodes, lang } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState("all");
  const [detailJobId, setDetailJobId] = useState<string | null>(() =>
    searchParams.get("job"),
  );

  const activeCount = jobs.filter(active).length;
  const finishedCount = jobs.length - activeCount;

  useEffect(() => {
    const target = searchParams.get("job");
    if (target) setDetailJobId(target);
  }, [searchParams]);

  const visible = jobs.filter(
    (j) => filter === "all" || (filter === "active" ? active(j) : !active(j)),
  );

  const activeDetailJob = detailJobId
    ? jobs.find((j) => j.id === detailJobId) || null
    : null;

  function openDetail(id: string) {
    setDetailJobId(id);
  }

  function closeDetail() {
    setDetailJobId(null);
    if (searchParams.get("job")) setSearchParams({});
  }

  return (
    <>
      <PageTitle
        title={t("测试任务", "Test tasks")}
        description={t(
          "表格汇总全部测速与 AGY 验证记录，点击「详情」在弹框中查看逐节点明细与响应日志。",
          "Table view of all latency checks and AGY verification runs. Open Details to inspect per-node traces.",
        )}
      >
        <button
          className="button danger"
          disabled={busy || !jobs.some((job) => !active(job))}
          onClick={() => {
            if (
              window.confirm(
                t(
                  "清空所有已结束的任务记录？节点的测速和验证结果会保留，进行中的任务会继续运行。",
                  "Clear all finished task records? Node latency and verification results will be kept, and active tasks will keep running.",
                ),
              )
            )
              act(
                () => api("/jobs", { method: "DELETE" }),
                t("已结束的任务记录已清空", "Finished task records cleared"),
              );
          }}
        >
          <Trash2 size={14} />
          {t("清空已结束任务", "Clear finished tasks")}
        </button>
        <button
          className="button primary"
          disabled={busy || !nodes.length}
          onClick={() => submit("test")}
        >
          <Play size={14} />
          {t("验证全部节点", "Verify all nodes")}
        </button>
      </PageTitle>

      <div className="tasks-toolbar">
        <div className="tab-pills">
          {(
            [
              ["all", t("全部任务", "All"), jobs.length],
              ["active", t("进行中", "Active"), activeCount],
              ["finished", t("已完成", "Finished"), finishedCount],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              className={filter === key ? "active" : ""}
              onClick={() => setFilter(key)}
            >
              <span>{label}</span>
              <span className="tab-count mono">{count}</span>
            </button>
          ))}
        </div>

        <span className="tasks-live-meta">
          <span className={`status-dot ${activeCount > 0 ? "live" : ""}`} />
          <span>
            {activeCount} {t("个进行中", "active")} ·{" "}
            {t("独立进程隔离执行", "Isolated execution")}
          </span>
        </span>
      </div>

      {visible.length > 0 ? (
        <section className="panel-card">
          <div className="table-scroll">
            <table className="data-table tasks-table">
              <thead>
                <tr>
                  <th>{t("任务类型", "Task")}</th>
                  <th>{t("账号 / 模型", "Account & Model")}</th>
                  <th>{t("订阅范围", "Subscriptions")}</th>
                  <th>{t("进度 / 通过", "Progress & Passed")}</th>
                  <th>{t("状态", "Status")}</th>
                  <th>{t("创建时间", "Created")}</th>
                  <th className="col-actions">{t("操作", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((job) => {
                  const pct = job.total
                    ? Math.min(
                        100,
                        Math.round((job.completed / job.total) * 100),
                      )
                    : 0;
                  const isRunning = active(job);
                  const jobSources = job.sources || [];
                  const barTone = isRunning
                    ? "is-running"
                    : job.passed === 0 && job.completed > 0
                      ? "is-empty"
                      : "is-done";

                  return (
                    <tr
                      className={`task-card ${isRunning ? "is-current" : ""}`}
                      key={job.id}
                    >
                      <td>
                        <div className="task-cell-title">
                          <button
                            type="button"
                            className="node-trigger"
                            onClick={() => openDetail(job.id)}
                          >
                            {job.type === "probe"
                              ? t("节点连接测速", "Latency check")
                              : job.type === "best"
                                ? t("自动优选出口", "Auto select")
                                : t("AGY 可用性验证", "AGY verification")}
                          </button>
                          <code className="task-cell-id mono">{job.id}</code>
                          {job.error && (
                            <span className="task-cell-err">{job.error}</span>
                          )}
                        </div>
                      </td>

                      <td>
                        <div className="task-cell-meta">
                          {job.type === "probe" ? (
                            <span className="dense-muted">
                              {job.concurrency
                                ? `${job.concurrency} ${t("并发", "workers")}`
                                : "—"}
                            </span>
                          ) : (
                            <>
                              <span className="mono">
                                {job.profile || t("默认账号", "Default")}
                              </span>
                              {job.model && (
                                <small className="mono">{job.model}</small>
                              )}
                            </>
                          )}
                        </div>
                      </td>

                      <td>
                        <span
                          className="task-cell-sources"
                          title={jobSources.join(", ")}
                        >
                          {jobSources.length > 0 ? jobSources.join("、") : "—"}
                        </span>
                      </td>

                      <td>
                        <div className="pipeline-cell-progress">
                          <div className="compact-bar" aria-hidden="true">
                            <span
                              className={barTone}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="pipeline-counts mono">
                            <strong
                              className={
                                job.passed > 0 ? "good" : "dense-muted"
                              }
                            >
                              {job.passed}
                            </strong>
                            <span>
                              /{job.total}{" "}
                              <small>
                                ({job.completed}/{job.total})
                              </small>
                            </span>
                          </span>
                        </div>
                      </td>

                      <td>
                        <Badge status={job.status} />
                      </td>

                      <td className="mono task-cell-time">
                        {timeLabel(job.created_at, lang)}
                      </td>

                      <td className="col-actions">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button small"
                            onClick={() => openDetail(job.id)}
                          >
                            <FileText size={12} />
                            {t("详情", "Details")}
                          </button>
                          {isRunning && (
                            <button
                              type="button"
                              className="button small"
                              disabled={busy}
                              onClick={() =>
                                act(
                                  () => post(`/jobs/${job.id}/cancel`),
                                  t("取消请求已发送", "Cancellation requested"),
                                )
                              }
                            >
                              <Square size={11} />
                              {t("取消", "Cancel")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="button small danger"
                            aria-label={t(
                              `删除任务 ${job.id}`,
                              `Delete task ${job.id}`,
                            )}
                            title={
                              isRunning
                                ? t(
                                    "先取消任务，结束后可删除记录",
                                    "Cancel the task and wait for it to finish before deleting",
                                  )
                                : undefined
                            }
                            disabled={busy || isRunning}
                            onClick={() => {
                              if (
                                window.confirm(
                                  t(
                                    `删除任务「${job.id}」的记录？节点的测速和验证结果会保留。`,
                                    `Delete task record “${job.id}”? Node latency and verification results will be kept.`,
                                  ),
                                )
                              )
                                act(
                                  () =>
                                    api(`/jobs/${encodeURIComponent(job.id)}`, {
                                      method: "DELETE",
                                    }),
                                  t("任务记录已删除", "Task record deleted"),
                                );
                            }}
                          >
                            <Trash2 size={12} />
                            {t("删除", "Delete")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="panel-card">
          <Empty
            icon={Activity}
            title={t("这里还没有任务", "No tasks here yet")}
            description={t(
              "运行一次批量测速或验证，结果会以表格形式实时汇总在这里。",
              "Start a batch check or verification run to inspect results here.",
            )}
          />
        </section>
      )}

      {activeDetailJob && (
        <TaskDetailModal job={activeDetailJob} onClose={closeDetail} />
      )}
    </>
  );
}

function TaskDetailModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { t, lang } = useApp();
  const [sourceFilter, setSourceFilter] = useState("");
  const [stateFilter, setStateFilter] = useState<
    "all" | "running" | "passed" | "failed"
  >("all");
  const [openTrace, setOpenTrace] = useState<Set<string>>(new Set());

  const detailQuery = useQuery({
    queryKey: ["job", job.id],
    queryFn: () => api<JobDetail>(`/jobs/${encodeURIComponent(job.id)}`),
    refetchInterval: active(job) ? 2000 : false,
  });

  const items = detailQuery.data?.items || [];

  const sources = useMemo(
    () => [...new Set(items.map((i) => i.subscription).filter(Boolean))],
    [items],
  );

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (sourceFilter && item.subscription !== sourceFilter) return false;
      if (stateFilter === "running")
        return item.state === "running" || item.state === "queued";
      if (stateFilter === "passed") return item.ok;
      if (stateFilter === "failed")
        return (
          !item.ok &&
          item.state !== "queued" &&
          item.state !== "running" &&
          item.state !== "skipped"
        );
      return true;
    });
  }, [items, sourceFilter, stateFilter]);

  function toggleTrace(nodeId: string) {
    setOpenTrace((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }

  const taskTitle =
    job.type === "probe"
      ? t("节点连接测速详情", "Latency check details")
      : job.type === "best"
        ? t("自动优选出口详情", "Auto selection details")
        : t("AGY 可用性验证详情", "AGY verification details");

  const runningItems = items.filter(
    (i) => i.state === "running" || i.state === "queued",
  ).length;
  const passedItems = items.filter((i) => i.ok).length;
  const failedItems = items.filter(
    (i) =>
      !i.ok &&
      i.state !== "queued" &&
      i.state !== "running" &&
      i.state !== "skipped",
  ).length;

  return (
    <Modal
      wide
      title={taskTitle}
      description={`${job.id} · ${timeLabel(job.created_at, lang)}`}
      onClose={onClose}
    >
      <div className="task-modal-body">
        <div className="task-modal-meta">
          <Badge status={job.status} />
          {job.profile && (
            <span className="task-meta-chip mono">
              {t("账号", "Account")}: {job.profile}
            </span>
          )}
          {job.model && (
            <span className="task-meta-chip mono">{job.model}</span>
          )}
          <span className="task-meta-chip mono">
            {t("通过", "Passed")} {job.passed}/{job.total} ·{" "}
            {t("已完成", "Done")} {job.completed}/{job.total}
          </span>
        </div>

        {job.error && <div className="inline-error">{job.error}</div>}

        {detailQuery.isLoading ? (
          <div className="callout-box">
            <Loader2 className="spin" size={14} />
            <span>{t("正在加载逐节点明细…", "Loading node results…")}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="callout-box">
            <span>
              {t(
                "该历史任务未记录逐节点明细，后续新任务将自动保存完整结果与响应日志。",
                "No per-node records stored for this legacy task.",
              )}
            </span>
          </div>
        ) : (
          <>
            <div className="task-modal-filterbar">
              <div className="detail-filter-row">
                {(
                  [
                    ["all", t("全部", "All"), items.length],
                    ["passed", t("通过", "Passed"), passedItems],
                    ["failed", t("未通过", "Failed"), failedItems],
                    ["running", t("进行中", "Active"), runningItems],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className={`mini-filter ${stateFilter === key ? "active" : ""}`}
                    onClick={() => setStateFilter(key)}
                  >
                    {label} <span className="mono">{count}</span>
                  </button>
                ))}
              </div>

              {sources.length > 1 && (
                <select
                  className="select-control"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  aria-label={t("筛选订阅明细", "Filter subscription")}
                >
                  <option value="">{t("全部订阅", "All subscriptions")}</option>
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="task-modal-table-wrap">
              <table className="dense-result-table">
                <thead>
                  <tr>
                    <th>{t("节点名称", "Node")}</th>
                    <th>{t("订阅", "Source")}</th>
                    <th>{t("延迟", "Latency")}</th>
                    <th>{t("结果", "Result")}</th>
                    <th>{t("说明 / 错误", "Summary")}</th>
                    <th className="col-actions">{t("响应日志", "Trace")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item: JobItem) => {
                    const hasTrace = Boolean(
                      item.attempts?.length || item.error,
                    );
                    const traceOpen = openTrace.has(item.node_id);
                    return (
                      <ResultRow
                        key={item.node_id}
                        item={item}
                        hasTrace={hasTrace}
                        traceOpen={traceOpen}
                        onToggle={() => toggleTrace(item.node_id)}
                      />
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="detail-empty-filter">
                        {t(
                          "当前筛选条件下没有节点",
                          "No nodes match this filter",
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            {t("关闭", "Close")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ResultRow({
  item,
  hasTrace,
  traceOpen,
  onToggle,
}: {
  item: JobItem;
  hasTrace: boolean;
  traceOpen: boolean;
  onToggle: () => void;
}) {
  const { t } = useApp();
  const totalSec = item.attempts?.reduce((sum, a) => sum + a.seconds, 0);

  return (
    <>
      <tr className={item.state === "running" ? "is-running" : ""}>
        <td className="dense-node-cell">
          {item.state === "running" ? (
            <Loader2 className="spin" size={12} />
          ) : (
            <span
              className={`status-dot ${item.ok ? "live" : item.state === "queued" ? "" : "fail"}`}
            />
          )}
          <strong>{item.name}</strong>
        </td>
        <td className="dense-muted">{item.subscription || "—"}</td>
        <td className="mono">
          {item.delay_ms ? (
            <span className="detail-delay">
              <SignalMeter delay={item.delay_ms} />
              {item.delay_ms} ms
            </span>
          ) : (
            "—"
          )}
        </td>
        <td>
          <Badge status={item.state} />
        </td>
        <td className="dense-summary" title={item.error || undefined}>
          {item.error ? (
            <span className="dense-err">{item.error}</span>
          ) : totalSec ? (
            <span className="mono dense-muted">
              {item.attempts?.length}x · {totalSec.toFixed(1)}s
            </span>
          ) : (
            "—"
          )}
        </td>
        <td className="col-actions">
          {hasTrace ? (
            <button type="button" className="trace-toggle" onClick={onToggle}>
              <Terminal size={11} />
              {traceOpen ? t("收起", "Hide") : t("日志", "Log")}
            </button>
          ) : (
            <span className="dense-muted">—</span>
          )}
        </td>
      </tr>
      {traceOpen && hasTrace && (
        <tr className="dense-trace-row">
          <td colSpan={6}>
            <div className="detail-trace-panel">
              {item.error && <div className="inline-error">{item.error}</div>}
              {item.attempts?.map((attempt, idx) => (
                <div className="trace-block" key={idx}>
                  <div className="trace-head">
                    <strong>
                      {t(`请求 ${idx + 1}`, `Request ${idx + 1}`)}
                    </strong>
                    <span className="mono">
                      {attempt.ok
                        ? t("成功", "Passed")
                        : statusLabel(attempt.status, t)}{" "}
                      · {attempt.seconds.toFixed(1)}s
                    </span>
                  </div>
                  <pre className="mono">
                    {attempt.response || t("(无输出)", "(empty response)")}
                  </pre>
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
