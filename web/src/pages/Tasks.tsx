import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Loader2,
  Play,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { api, post, type Job, type JobDetail, type JobItem } from "../api";
import { useApp, active, timeLabel, statusLabel } from "../context";
import { Badge, Empty, PageTitle, SignalMeter } from "../components/ui";

export function Tasks() {
  const { t, jobs, act, busy, submit, nodes, lang } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const target = searchParams.get("job");
    return target ? new Set([target]) : new Set();
  });

  const activeCount = jobs.filter(active).length;
  const finishedCount = jobs.length - activeCount;

  useEffect(() => {
    const target = searchParams.get("job");
    if (target) {
      setExpanded((prev) => new Set(prev).add(target));
    }
  }, [searchParams]);

  useEffect(() => {
    const runningJob = jobs.find(active);
    if (runningJob && expanded.size === 0 && !searchParams.get("job")) {
      setExpanded(new Set([runningJob.id]));
    }
  }, [jobs]);

  const visible = jobs.filter(
    (j) => filter === "all" || (filter === "active" ? active(j) : !active(j)),
  );

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (searchParams.get("job") === id) setSearchParams({});
      } else {
        next.add(id);
      }
      return next;
    });
  }

  return (
    <>
      <PageTitle
        title={t("测试任务", "Test tasks")}
        description={t(
          "流水线视图汇总全部测速与 AGY 验证记录，点击任意行展开逐节点结果表。",
          "Pipeline ledger for latency checks and AGY verification runs. Click any row to inspect node results.",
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
        <section className="panel-card pipeline-panel">
          <div className="pipeline-head">
            <span>{t("任务类型", "Task")}</span>
            <span>{t("账号 / 模型", "Account & Model")}</span>
            <span>{t("订阅范围", "Subscriptions")}</span>
            <span>{t("进度 / 通过", "Progress & Passed")}</span>
            <span>{t("状态", "Status")}</span>
            <span>{t("创建时间", "Created")}</span>
            <span className="pipeline-col-end">{t("操作", "Actions")}</span>
          </div>

          <div className="pipeline-body">
            {visible.map((job) => {
              const pct = job.total
                ? Math.min(100, Math.round((job.completed / job.total) * 100))
                : 0;
              const isOpen = expanded.has(job.id);
              const isRunning = active(job);
              const jobSources = job.sources || [];

              return (
                <div
                  className={`task-card pipeline-item ${isOpen ? "is-open" : ""} ${isRunning ? "is-running" : ""}`}
                  key={job.id}
                >
                  <div className="pipeline-row">
                    <div className="pipeline-cell-main">
                      <button
                        type="button"
                        className="pipeline-expand-btn"
                        onClick={() => toggleExpand(job.id)}
                        aria-expanded={isOpen}
                      >
                        {isOpen ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                        <strong>
                          {job.type === "probe"
                            ? t("节点连接测速", "Latency check")
                            : job.type === "best"
                              ? t("自动优选出口", "Auto select")
                              : t("AGY 可用性验证", "AGY verification")}
                        </strong>
                      </button>
                      <code className="pipeline-id mono">{job.id}</code>
                    </div>

                    <div className="pipeline-cell-meta">
                      {job.type === "probe" ? (
                        <span className="muted-inline">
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

                    <div
                      className="pipeline-cell-sources"
                      title={jobSources.join(", ")}
                    >
                      {jobSources.length > 0 ? jobSources.join("、") : "—"}
                    </div>

                    <div className="pipeline-cell-progress">
                      <div className="compact-bar" aria-hidden="true">
                        <span
                          className={isRunning ? "is-running" : ""}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="pipeline-counts mono">
                        <strong className="good">{job.passed}</strong>
                        <span>
                          /{job.total}{" "}
                          <small>
                            ({job.completed}/{job.total})
                          </small>
                        </span>
                      </span>
                    </div>

                    <div className="pipeline-cell-status">
                      <Badge status={job.status} />
                    </div>

                    <div className="pipeline-cell-time mono">
                      {timeLabel(job.created_at, lang)}
                    </div>

                    <div className="pipeline-cell-actions">
                      <button
                        type="button"
                        className="button small"
                        onClick={() => toggleExpand(job.id)}
                      >
                        {isOpen ? t("收起", "Hide") : t("详情", "Details")}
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
                  </div>

                  {job.error && (
                    <div className="pipeline-row-error">{job.error}</div>
                  )}

                  {isOpen && <TaskDetailsTable job={job} />}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="panel-card">
          <Empty
            icon={Activity}
            title={t("这里还没有任务", "No tasks here yet")}
            description={t(
              "运行一次批量测速或验证，流水线结果会实时汇总在这里。",
              "Start a batch check or verification run to inspect results here.",
            )}
          />
        </section>
      )}
    </>
  );
}

function TaskDetailsTable({ job }: { job: Job }) {
  const { t } = useApp();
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

  if (detailQuery.isLoading) {
    return (
      <div className="pipeline-detail-state">
        <Loader2 className="spin" size={14} />
        <span>{t("正在加载明细…", "Loading node results…")}</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="pipeline-detail-state">
        <span>
          {t(
            "该历史任务未保存逐节点明细，新发起的任务将展示完整表格与请求日志。",
            "No per-node records stored for this legacy task.",
          )}
        </span>
      </div>
    );
  }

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
    <div className="pipeline-detail-wrap">
      <div className="pipeline-detail-bar">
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

      <div className="dense-result-scroll">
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
              const hasTrace = Boolean(item.attempts?.length || item.error);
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
                  {t("当前筛选条件下没有节点", "No nodes match this filter")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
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
        <td className="dense-summary">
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
