import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers3,
  Loader2,
  Play,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Zap,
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

  // Auto-expand the first running task if user hasn't opened anything yet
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
          "实时查看正在验证的订阅范围、逐节点结果与 AGY 请求详情。",
          "Inspect target subscriptions, live per-node results, and AGY request traces in real time.",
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
          <Trash2 size={15} />
          {t("清空已结束任务", "Clear finished tasks")}
        </button>
        <button
          className="button primary"
          disabled={busy || !nodes.length}
          onClick={() => submit("test")}
        >
          <Play size={15} />
          {t("验证全部节点", "Verify all nodes")}
        </button>
      </PageTitle>

      <div className="live-strip">
        <div className="live-strip-left">
          <span className={`pulse-dot ${activeCount > 0 ? "live" : ""}`} />
          <strong>
            {activeCount} {t("个任务正在进行", "active tasks")}
          </strong>
          <span className="live-strip-note">
            {t(
              "每个节点在独立沙箱中测试，当前代理不受影响",
              "Nodes are tested in isolated workers without switching active exit",
            )}
          </span>
        </div>
        <span className="live-tag">{t("实时同步", "Live stream")}</span>
      </div>

      <div className="tab-pills">
        {(
          [
            ["all", t("全部任务", "All tasks"), jobs.length],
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

      <div className="task-stack">
        {visible.map((job) => {
          const pct = job.total
            ? Math.min(100, Math.round((job.completed / job.total) * 100))
            : 0;
          const isOpen = expanded.has(job.id);
          const jobSources = job.sources || [];

          return (
            <section className="task-card" key={job.id}>
              <div className="task-card-top">
                <div className="task-ident">
                  <span
                    className={`activity-icon ${active(job) ? "running" : ""}`}
                  >
                    {active(job) ? (
                      <Loader2 className="spin" size={16} />
                    ) : job.type === "probe" ? (
                      <Zap size={16} />
                    ) : (
                      <ShieldCheck size={16} />
                    )}
                  </span>
                  <div className="task-heading">
                    <h3>
                      {job.type === "probe"
                        ? t("节点连接测速", "Node latency check")
                        : job.type === "best"
                          ? t("自动优选出口", "Automatic exit selection")
                          : t(
                              "AGY 可用性验证",
                              "AGY availability verification",
                            )}
                    </h3>
                    <p>
                      {timeLabel(job.created_at, lang)} ·{" "}
                      <code className="mono">{job.id}</code>
                    </p>
                  </div>
                </div>

                <div className="task-controls">
                  <Badge status={job.status} />
                  <button
                    className="button small"
                    onClick={() => toggleExpand(job.id)}
                    aria-expanded={isOpen}
                  >
                    {isOpen ? (
                      <ChevronUp size={13} />
                    ) : (
                      <ChevronDown size={13} />
                    )}
                    {isOpen
                      ? t("收起详情", "Hide details")
                      : t("查看详情", "Details")}
                  </button>
                  {active(job) && (
                    <button
                      className="button small"
                      disabled={busy}
                      onClick={() =>
                        act(
                          () => post(`/jobs/${job.id}/cancel`),
                          t("取消请求已发送", "Cancellation requested"),
                        )
                      }
                    >
                      <Square size={12} />
                      {t("取消", "Cancel")}
                    </button>
                  )}
                  <button
                    className="button small danger"
                    aria-label={t(
                      `删除任务 ${job.id}`,
                      `Delete task ${job.id}`,
                    )}
                    title={
                      active(job)
                        ? t(
                            "先取消任务，结束后可删除记录",
                            "Cancel the task and wait for it to finish before deleting",
                          )
                        : undefined
                    }
                    disabled={busy || active(job)}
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
                    <Trash2 size={13} />
                    {t("删除", "Delete")}
                  </button>
                </div>
              </div>

              {(jobSources.length > 0 || job.model || job.concurrency) && (
                <div className="task-scope-bar">
                  {jobSources.length > 0 && (
                    <div className="scope-group">
                      <span className="scope-label">
                        <Layers3 size={12} />
                        {t("验证订阅", "Subscriptions")}
                      </span>
                      <div className="scope-pills">
                        {jobSources.map((src) => (
                          <span className="source-pill" key={src}>
                            {src}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="scope-meta">
                    {job.type !== "probe" && (
                      <span className="meta-chip">
                        {t("验证账号", "Account")}:{" "}
                        {job.profile || t("管理器默认账号", "Manager default")}
                      </span>
                    )}
                    {job.model && (
                      <span className="meta-chip mono">
                        <Cpu size={12} />
                        {job.model}
                      </span>
                    )}
                    {job.concurrency ? (
                      <span className="meta-chip mono">
                        {job.concurrency} {t("并发", "workers")}
                      </span>
                    ) : null}
                  </div>
                </div>
              )}

              <div className="task-meter">
                <div className="progress-track">
                  <span
                    className={active(job) ? "is-running" : ""}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="task-meter-meta">
                  <span className="mono">
                    {job.completed}/{job.total} {t("已完成", "completed")} (
                    {pct}%)
                  </span>
                  <strong className="good mono">
                    {job.passed}{" "}
                    {job.type === "probe"
                      ? t("个连通", "reachable")
                      : t("个可用", "verified")}
                  </strong>
                </div>
              </div>

              {job.error && <div className="inline-error">{job.error}</div>}

              {isOpen && <TaskDetailsPanel job={job} />}
            </section>
          );
        })}
      </div>

      {visible.length === 0 && (
        <section className="surface-card">
          <Empty
            icon={Activity}
            title={t("这里还没有任务", "No tasks here yet")}
            description={t(
              "运行一次测速或验证，结果会实时显示在这里。",
              "Start a latency or verification task to see live results here.",
            )}
          />
        </section>
      )}
    </>
  );
}

function TaskDetailsPanel({ job }: { job: Job }) {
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

  const sourceStats = useMemo(() => {
    const map = new Map<
      string,
      { total: number; passed: number; running: number }
    >();
    for (const item of items) {
      const key = item.subscription || t("未分类", "Uncategorized");
      const entry = map.get(key) || { total: 0, passed: 0, running: 0 };
      entry.total++;
      if (item.ok) entry.passed++;
      if (item.state === "running") entry.running++;
      map.set(key, entry);
    }
    return [...map.entries()];
  }, [items, t]);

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
      <div className="task-detail-box loading">
        <Loader2 className="spin" size={16} />
        <span>{t("正在加载任务详情…", "Loading task details…")}</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="task-detail-box empty">
        <span>
          {t(
            "该历史任务未记录逐节点明细，后续新发起的测试会自动记录完整过程与响应日志。",
            "No per-node records stored for this legacy task. New tasks record full progress and response traces automatically.",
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
    <div className="task-detail-box">
      {sourceStats.length > 0 && (
        <div className="detail-sub-summary">
          <button
            className={`sub-stat-chip ${sourceFilter === "" ? "active" : ""}`}
            onClick={() => setSourceFilter("")}
          >
            <span>{t("全部订阅", "All subscriptions")}</span>
            <code className="mono">
              {passedItems}/{items.length}
            </code>
          </button>
          {sourceStats.map(([name, st]) => (
            <button
              key={name}
              className={`sub-stat-chip ${sourceFilter === name ? "active" : ""}`}
              onClick={() => setSourceFilter(sourceFilter === name ? "" : name)}
            >
              {st.running > 0 && <Loader2 className="spin" size={11} />}
              <span>{name}</span>
              <code className="mono">
                {st.passed}/{st.total}
              </code>
            </button>
          ))}
        </div>
      )}

      <div className="detail-filter-row">
        {(
          [
            ["all", t("全部节点", "All"), items.length],
            ["running", t("进行/排队", "Active"), runningItems],
            ["passed", t("通过", "Passed"), passedItems],
            ["failed", t("失败", "Failed"), failedItems],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            className={`mini-filter ${stateFilter === key ? "active" : ""}`}
            onClick={() => setStateFilter(key)}
          >
            {label} <span className="mono">{count}</span>
          </button>
        ))}
      </div>

      <div className="detail-node-list">
        {filtered.map((item: JobItem) => {
          const hasTrace = Boolean(item.attempts?.length || item.error);
          const traceOpen = openTrace.has(item.node_id);

          return (
            <div
              className={`detail-node-item ${item.state === "running" ? "is-running" : ""}`}
              key={item.node_id}
            >
              <div className="detail-node-row">
                <div className="detail-node-main">
                  <div className="detail-node-name">
                    {item.state === "running" && (
                      <Loader2 className="spin running-spinner" size={13} />
                    )}
                    <strong>{item.name}</strong>
                    <span className="source-pill compact">
                      {item.subscription}
                    </span>
                  </div>
                  {item.error && !traceOpen && (
                    <span className="detail-error-preview">{item.error}</span>
                  )}
                </div>

                <div className="detail-node-right">
                  {item.delay_ms ? (
                    <span className="detail-delay mono">
                      <SignalMeter delay={item.delay_ms} />
                      {item.delay_ms} ms
                    </span>
                  ) : null}
                  <Badge status={item.state} />
                  {hasTrace && (
                    <button
                      className="trace-toggle"
                      onClick={() => toggleTrace(item.node_id)}
                    >
                      <Terminal size={12} />
                      {traceOpen
                        ? t("收起日志", "Hide log")
                        : t("请求日志", "Logs")}
                    </button>
                  )}
                </div>
              </div>

              {traceOpen && hasTrace && (
                <div className="detail-trace-panel">
                  {item.error && (
                    <div className="inline-error">{item.error}</div>
                  )}
                  {item.attempts?.map((attempt, idx) => (
                    <div
                      className={`trace-block ${attempt.ok ? "ok" : "fail"}`}
                      key={idx}
                    >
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
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="detail-empty-filter">
            {t("当前筛选条件下没有节点", "No nodes match this filter")}
          </div>
        )}
      </div>
    </div>
  );
}
