import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api, type ProfileStatus } from "../api";
import { useApp, timeLabel } from "../context";

interface Usage {
  name: string;
  status: string;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  thinking: number;
  files: number;
  records: number;
  measured: number;
  missing: number;
  duplicates: number;
  errors: number;
  checked_at: string;
}

export function ProfileUsage() {
  const { t, lang } = useApp();
  const query = useQuery({
    queryKey: ["profile-usage"],
    queryFn: () => api<Usage[]>("/slots/usage"),
    refetchInterval: 60000,
    staleTime: 30000,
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

  const fmt = (n: number) =>
    new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US").format(n);

  return (
    <section className="section-block" id="profiles-usage">
      <div className="section-bar">
        <div>
          <h2>{t("Token 用量 · 本机历史", "Token usage · Local history")}</h2>
          <p>
            {t(
              "按 Profile 汇总本机保留的生成记录（含迁移历史与验证请求），非账号全设备账单或剩余额度。",
              "Aggregates retained local generation records per profile. Not an all-device bill or remaining quota.",
            )}
          </p>
        </div>
        <button
          className="button small"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          <RefreshCw
            size={13}
            className={query.isFetching ? "spin" : ""}
            aria-hidden="true"
          />
          {query.isFetching
            ? t("读取中…", "Loading…")
            : t("刷新用量", "Refresh usage")}
        </button>
      </div>

      {query.isError && (
        <div className="inline-error" role="alert">
          {t("用量读取失败：", "Usage unavailable: ")}
          {query.error.message}
        </div>
      )}

      {!query.isError && (
        <div className="profile-grid">
          {query.data?.map((u, index) => {
            const tone = ["coral", "amber", "rose", "sky", "copper"][index % 5];
            const statusTone =
              u.status === "available"
                ? "good"
                : u.status === "partial"
                  ? "live"
                  : "neutral";
            return (
              <article
                className={`profile-status-card card-tone-${tone}`}
                key={u.name}
              >
                <div className="profile-card-head">
                  <div className="profile-usage-title">
                    <h3 className="mono">{u.name}</h3>
                    {emailByName.get(u.name) && (
                      <span className="usage-account-email mono">
                        {emailByName.get(u.name)}
                      </span>
                    )}
                  </div>
                  <small className={`badge ${statusTone}`}>
                    <span className="badge-dot" />
                    {u.status === "available"
                      ? t("已读取", "Available")
                      : u.status === "partial"
                        ? t("部分记录可统计", "Partial coverage")
                        : u.status === "no_data"
                          ? t("暂无可统计记录", "No usage records")
                          : t("无法读取", "Unavailable")}
                  </small>
                </div>

                {u.measured > 0 ? (
                  <dl className="kv-list tabular">
                    <div className="kv-row">
                      <dt>
                        {t(
                          "输入 tokens（原始计数）",
                          "Input tokens (reported)",
                        )}
                      </dt>
                      <dd className="mono">{fmt(u.input)}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>{t("输出 tokens", "Output tokens")}</dt>
                      <dd className="mono">{fmt(u.output)}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>{t("缓存读取 / 写入", "Cache read / write")}</dt>
                      <dd className="mono">
                        {fmt(u.cache_read)} / {fmt(u.cache_write)}
                      </dd>
                    </div>
                    <div className="kv-row">
                      <dt>
                        {t(
                          "推理 tokens（单列，不额外相加）",
                          "Thinking tokens (separate)",
                        )}
                      </dt>
                      <dd className="mono">{fmt(u.thinking)}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="usage-empty-dash">—</p>
                )}

                <div className="card-meta-foot">
                  <span>
                    {t(
                      `${u.files} 个会话库 · ${u.measured} 条含用量记录`,
                      `${u.files} databases · ${u.measured} measured records`,
                    )}
                  </span>
                  {(u.missing > 0 || u.errors > 0 || u.duplicates > 0) && (
                    <small>
                      {t(
                        `缺少计数 ${u.missing} · 读取异常 ${u.errors} · 去重 ${u.duplicates}`,
                        `Missing ${u.missing} · Errors ${u.errors} · Deduped ${u.duplicates}`,
                      )}
                    </small>
                  )}
                  <small className="mono">
                    {timeLabel(u.checked_at, lang)}
                  </small>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="footnote-line">
        {t(
          "每分钟刷新。输入与缓存计数的包含关系依模型而异，不盲目相加；删除本地会话会减少统计。",
          "Refreshes every minute. Input and cache counters vary by model and are not summed.",
        )}
      </p>
    </section>
  );
}
