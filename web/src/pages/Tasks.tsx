import { useState } from "react";
import {
  Activity,
  Loader2,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Zap,
} from "lucide-react";
import { api, post } from "../api";
import { useApp, active, timeLabel } from "../context";
import { Badge, Empty, PageTitle } from "../components/ui";

export function Tasks() {
  const { t, jobs, act, busy, submit, nodes, lang } = useApp();
  const [filter, setFilter] = useState("all");
  const visible = jobs.filter(
    (j) => filter === "all" || (filter === "active" ? active(j) : !active(j)),
  );
  return (
    <>
      <PageTitle
        title={t("测试任务", "Test tasks")}
        description={t(
          "后台并发运行，实时查看进度。关闭页面也不会中断测试。",
          "Run concurrent checks in the background. Closing this page does not stop a task.",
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
          <Trash2 size={16} />
          {t("清空已结束任务", "Clear finished tasks")}
        </button>
        <button
          className="button primary"
          disabled={busy || !nodes.length}
          onClick={() => submit("test")}
        >
          <Play size={17} />
          {t("验证全部节点", "Verify all nodes")}
        </button>
      </PageTitle>
      <div className="task-summary">
        <span className="task-summary-icon">
          <Activity size={22} />
        </span>
        <div>
          <strong>
            {jobs.filter(active).length} {t("个任务正在进行", "active tasks")}
          </strong>
          <p>
            {t(
              "每个节点拥有独立代理出口，当前代理保持不变。",
              "Each node has an isolated proxy exit. Your active exit stays unchanged.",
            )}
          </p>
        </div>
        <span className="live-label">
          <span className="online-dot" />
          LIVE
        </span>
      </div>
      <div className="tabs">
        {[
          ["all", t("全部任务", "All tasks")],
          ["active", t("进行中", "Active")],
          ["finished", t("已完成", "Finished")],
        ].map(([key, label]) => (
          <button
            key={key}
            className={filter === key ? "active" : ""}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="task-list">
        {visible.map((job) => (
          <section className="task-card" key={job.id}>
            <div className="task-card-head">
              <span className={`task-icon ${active(job) ? "blue" : ""}`}>
                {active(job) ? (
                  <Loader2 className="spin" size={21} />
                ) : job.type === "probe" ? (
                  <Zap size={21} />
                ) : (
                  <ShieldCheck size={21} />
                )}
              </span>
              <div>
                <h3>
                  {job.type === "probe"
                    ? t("节点连接测速", "Node latency check")
                    : job.type === "best"
                      ? t("自动优选出口", "Automatic exit selection")
                      : t("AGY 可用性验证", "AGY availability verification")}
                </h3>
                <p>
                  {timeLabel(job.created_at, lang)} · <code>{job.id}</code>
                </p>
              </div>
              <Badge status={job.status} />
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
                  <Square size={13} />
                  {t("取消", "Cancel")}
                </button>
              )}
              <button
                className="button small danger"
                aria-label={t(`删除任务 ${job.id}`, `Delete task ${job.id}`)}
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
                <Trash2 size={14} />
                {t("删除", "Delete")}
              </button>
            </div>
            <div className="task-progress">
              <div className="progress-track">
                <span
                  style={{
                    width: `${job.total ? Math.min(100, (job.completed / job.total) * 100) : 0}%`,
                  }}
                />
              </div>
              <div>
                <span>
                  {job.completed}/{job.total} {t("已完成", "completed")}
                </span>
                <strong>
                  {job.passed}{" "}
                  {job.type === "probe"
                    ? t("个连通", "reachable")
                    : t("个可用", "verified")}
                </strong>
              </div>
            </div>
            {job.error && <div className="inline-error">{job.error}</div>}
          </section>
        ))}
      </div>
      {visible.length === 0 && (
        <section className="panel">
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
