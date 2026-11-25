import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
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
  const fmt = (n: number) =>
    new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US").format(n);
  return (
    <section className="config-card profile-overview">
      <div className="profile-heading">
        <h2>{t("Token 用量 · 本机历史", "Token usage · Local history")}</h2>
        <button
          className="button small"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          {query.isFetching
            ? t("读取中…", "Loading…")
            : t("刷新用量", "Refresh usage")}
        </button>
      </div>
      <p>
        {t(
          "按 Profile 汇总本机保留的生成记录，包含迁移历史及节点验证请求。不是账号全部设备的账单或剩余额度；更换同一 Profile 的登录账号不会拆分旧记录。",
          "Aggregates retained local generation records per profile, including migrated history and verification requests. This is not an all-device bill or remaining quota. Changing accounts within a profile does not separate old records.",
        )}
      </p>
      {query.isError && (
        <p role="alert">
          {t("用量读取失败：", "Usage unavailable: ")}
          {query.error.message}
        </p>
      )}
      {!query.isError && (
        <div className="profile-grid">
          {query.data?.map((u) => (
            <article className="profile-status-card" key={u.name}>
              <div className="profile-heading">
                <h3>{u.name}</h3>
                <small>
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
                <dl>
                  <dt>
                    {t("输入 tokens（原始计数）", "Input tokens (reported)")}
                  </dt>
                  <dd>{fmt(u.input)}</dd>
                  <dt>{t("输出 tokens", "Output tokens")}</dt>
                  <dd>{fmt(u.output)}</dd>
                  <dt>{t("缓存读取 / 写入", "Cache read / write")}</dt>
                  <dd>
                    {fmt(u.cache_read)} / {fmt(u.cache_write)}
                  </dd>
                  <dt>
                    {t(
                      "推理 tokens（单列，不额外相加）",
                      "Thinking tokens (not added again)",
                    )}
                  </dt>
                  <dd>{fmt(u.thinking)}</dd>
                </dl>
              ) : (
                <p>—</p>
              )}
              <p>
                {t(
                  `${u.files} 个会话库 · ${u.measured} 条含用量记录`,
                  `${u.files} conversation databases · ${u.measured} measured records`,
                )}
              </p>
              {(u.missing > 0 || u.errors > 0 || u.duplicates > 0) && (
                <small>
                  {t(
                    `缺少计数 ${u.missing} · 读取异常 ${u.errors} · 去重 ${u.duplicates}`,
                    `Missing counts ${u.missing} · Read errors ${u.errors} · Deduplicated ${u.duplicates}`,
                  )}
                </small>
              )}
              <p>
                <small>{timeLabel(u.checked_at, lang)}</small>
              </p>
            </article>
          ))}
        </div>
      )}
      <p>
        {t(
          "每分钟刷新。输入与缓存计数的包含关系依模型而异，因此不将它们盲目相加；删除本地会话会减少统计。没有官方额度数据时不推算百分比。",
          "Refreshes every minute. Input/cache inclusion varies by model, so counters are not blindly summed. Deleting local conversations reduces totals. No quota percentage is inferred.",
        )}
      </p>
    </section>
  );
}
