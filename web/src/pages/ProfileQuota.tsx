import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Gauge, Loader2, Play, RefreshCw, Square } from "lucide-react";
import { api, type ProfileStatus } from "../api";
import { useApp, timeLabel } from "../context";
import { accountTone } from "./Profiles";

export interface QuotaBucket {
  remaining_fraction?: number;
  remaining_amount?: number;
  reset_time?: string;
  reset_in_seconds?: number;
  disabled?: boolean;
}

export interface ProfileQuotaResult {
  name: string;
  email?: string;
  plan_tier?: string;
  checked_at: string;
  freshness: string;
  quota: Record<string, QuotaBucket>;
}

function formatResetCountdown(
  seconds: number | undefined,
  t: (zh: string, en: string) => string,
) {
  if (!seconds || seconds <= 0) return "";
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0
      ? t(`${days}天${remHours}小时后重置`, `Resets in ${days}d ${remHours}h`)
      : t(`${days}天后重置`, `Resets in ${days}d`);
  }
  if (hours > 0) {
    return mins > 0
      ? t(`${hours}小时${mins}分后重置`, `Resets in ${hours}h ${mins}m`)
      : t(`${hours}小时后重置`, `Resets in ${hours}h`);
  }
  return mins > 0
    ? t(`${mins}分钟后重置`, `Resets in ${mins}m`)
    : t("即将重置", "Resets soon");
}

function formatPercent(fraction: number) {
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

function quotaTone(
  bucket: QuotaBucket,
): "good" | "warn" | "danger" | "neutral" {
  if (bucket.disabled) return "neutral";
  if (bucket.remaining_fraction === undefined) return "good";
  if (bucket.remaining_fraction >= 0.5) return "good";
  if (bucket.remaining_fraction >= 0.2) return "warn";
  return "danger";
}

function authMethodLabel(
  method: string | undefined,
  t: (zh: string, en: string) => string,
) {
  if (!method) return "";
  if (method === "consumer") return t("个人版", "Consumer");
  if (method === "enterprise") return t("企业版", "Enterprise");
  return method;
}

function QuotaCard({
  profile,
  index,
  queryingName,
  error,
  onQuery,
}: {
  profile: ProfileStatus;
  index: number;
  queryingName: string | null;
  error: string;
  onQuery: (name: string) => Promise<void>;
}) {
  const { t, lang } = useApp();
  const cachedQuery = useQuery<ProfileQuotaResult | null>({
    queryKey: ["profile-quota", profile.name],
    queryFn: () =>
      api<ProfileQuotaResult | null>(
        `/slots/${encodeURIComponent(profile.name)}/quota`,
      ),
    staleTime: 30000,
  });

  const result = cachedQuery.data;
  const isThisQuerying = queryingName === profile.name;
  const anotherQuerying = queryingName !== null && !isThisQuerying;
  const noCredential = profile.credential !== "present";
  const tone = accountTone(index);
  const methodLabel = authMethodLabel(profile.auth_method, t);
  const displayEmail = result?.email || profile.account_email;
  const buckets = result
    ? Object.entries(result.quota).sort(([a], [b]) => a.localeCompare(b))
    : [];

  return (
    <article className={`profile-status-card card-tone-${tone}`}>
      <div className="profile-card-head">
        <div className="profile-title-group">
          <span
            className={`profile-avatar mono tone-${tone}`}
            aria-hidden="true"
          >
            {profile.name.slice(-1).toUpperCase()}
          </span>
          <h3 className="mono">{profile.name}</h3>
          <span className="port-inline mono">
            <span className={`status-dot ${profile.listening ? "live" : ""}`} />
            :{profile.port}
          </span>
        </div>

        <button
          type="button"
          className={`button small ${!result && !noCredential ? "primary" : ""}`}
          disabled={isThisQuerying || anotherQuerying || noCredential}
          title={
            noCredential
              ? t("未检测到登录凭据", "Account credentials not found")
              : anotherQuerying
                ? t(
                    `等待 ${queryingName} 查询完成`,
                    `Waiting for ${queryingName} query`,
                  )
                : undefined
          }
          onClick={() => void onQuery(profile.name)}
        >
          {isThisQuerying ? (
            <Loader2 size={12} className="spin" />
          ) : (
            <RefreshCw size={12} />
          )}
          <span>
            {isThisQuerying
              ? t("查询中…", "Querying…")
              : result
                ? t("重新查询", "Re-query")
                : t("查询额度", "Query quota")}
          </span>
        </button>
      </div>

      <div className="quota-identity-row">
        {displayEmail ? (
          <code className="quota-email mono">{displayEmail}</code>
        ) : (
          <span className="quota-email-muted">
            {noCredential
              ? t("未登录", "Not signed in")
              : t("已登录（未记录邮箱）", "Signed in (email unavailable)")}
          </span>
        )}
        <div className="quota-tags">
          {methodLabel && (
            <span className="auth-method-tag">{methodLabel}</span>
          )}
          {result?.plan_tier && (
            <span className="quota-tier-pill mono">{result.plan_tier}</span>
          )}
        </div>
      </div>

      {isThisQuerying && (
        <div className="quota-loading-box">
          <Loader2 size={14} className="spin" />
          <span>
            {t(
              "正在隔离启动 agy 采集模型剩余额度（约 5–15 秒）…",
              "Capturing remaining model quota in isolated cgroup (5–15s)…",
            )}
          </span>
        </div>
      )}

      {cachedQuery.isError && (
        <div className="inline-error quota-error" role="alert">
          {cachedQuery.error.message}
        </div>
      )}

      {error && (
        <div className="inline-error quota-error" role="alert">
          {error}
          {result && (
            <span>
              {" "}
              ·{" "}
              {t("保留上次成功查询结果", "Previous successful result retained")}
            </span>
          )}
        </div>
      )}

      {result && buckets.length > 0 ? (
        <>
          <div className="quota-bucket-list">
            {buckets.map(([key, bucket]) => {
              const bTone = quotaTone(bucket);
              const pct =
                bucket.disabled || bucket.remaining_fraction === undefined
                  ? 0
                  : Math.max(0, Math.min(100, bucket.remaining_fraction * 100));
              const hasValidReset =
                Boolean(bucket.reset_time) &&
                !bucket.reset_time!.startsWith("1970-01-01");
              const countdown = formatResetCountdown(
                hasValidReset
                  ? Math.max(
                      0,
                      Math.floor(
                        (Date.parse(bucket.reset_time!) - Date.now()) / 1000,
                      ),
                    )
                  : undefined,
                t,
              );
              const exactReset = hasValidReset
                ? timeLabel(bucket.reset_time!, lang)
                : "";
              const resetText = countdown || exactReset;

              return (
                <div className="quota-bucket-item" key={key}>
                  <div className="quota-bucket-top">
                    <span className="quota-bucket-name" title={key}>
                      {key}
                    </span>
                    <div className="quota-bucket-right">
                      {resetText && (
                        <span
                          className="quota-reset-pill"
                          title={exactReset || undefined}
                        >
                          <Clock size={10} aria-hidden="true" />
                          <span>{resetText}</span>
                        </span>
                      )}
                      <span
                        className={`quota-bucket-val tabular tone-${bTone}`}
                      >
                        {bucket.disabled
                          ? t("不可用", "Disabled")
                          : bucket.remaining_fraction !== undefined
                            ? formatPercent(bucket.remaining_fraction)
                            : (bucket.remaining_amount ?? "—")}
                      </span>
                    </div>
                  </div>
                  {bucket.remaining_fraction !== undefined && (
                    <div className="quota-bar-track" aria-hidden="true">
                      <span
                        className={`quota-bar-fill tone-${bTone}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="card-meta-foot">
            <span>
              {t(
                "上次成功查询 · 后端实时性未确认",
                "Last successful query; backend freshness unconfirmed",
              )}
            </span>
            <small className="mono">{timeLabel(result.checked_at, lang)}</small>
          </div>
        </>
      ) : (
        !isThisQuerying &&
        !error && (
          <div className="quota-empty-box">
            <Gauge size={16} aria-hidden="true" />
            <span>
              {noCredential
                ? t(
                    "未检测到登录凭据，请先在宿主机完成登录。",
                    "No credentials detected. Sign in on the host first.",
                  )
                : t(
                    "尚未查询，点击右上角「查询额度」手动检测各模型组余量。",
                    "Not queried yet. Click Query quota to inspect model remaining quota.",
                  )}
            </span>
          </div>
        )
      )}
    </article>
  );
}

export function ProfileQuota() {
  const { t } = useApp();
  const queryClient = useQueryClient();
  const [queryingName, setQueryingName] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [errorsByName, setErrorsByName] = useState<Record<string, string>>({});
  const cancelBatchRef = useRef(false);

  const query = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    staleTime: 5000,
  });

  const profiles = query.data || [];
  const queryable = profiles.filter((p) => p.credential === "present");

  async function queryOne(name: string) {
    setQueryingName(name);
    setErrorsByName((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    try {
      const data = await api<ProfileQuotaResult>(
        `/slots/${encodeURIComponent(name)}/quota`,
        { method: "POST" },
      );
      queryClient.setQueryData(["profile-quota", name], data);
    } catch (e) {
      setErrorsByName((prev) => ({
        ...prev,
        [name]: e instanceof Error ? e.message : String(e),
      }));
    } finally {
      setQueryingName(null);
    }
  }

  async function queryAllSequential() {
    if (queryable.length === 0 || queryingName !== null) return;
    cancelBatchRef.current = false;
    setBatchProgress({ current: 0, total: queryable.length });
    try {
      for (let i = 0; i < queryable.length; i++) {
        if (cancelBatchRef.current) break;
        setBatchProgress({ current: i + 1, total: queryable.length });
        await queryOne(queryable[i].name);
      }
    } finally {
      setBatchProgress(null);
      cancelBatchRef.current = false;
    }
  }

  return (
    <section className="section-block" id="profiles-quota">
      <div className="section-bar">
        <div>
          <h2>{t("账号剩余额度", "Remaining account quota")}</h2>
          <p>
            {t(
              "按需手动查询各账号模型组剩余额度及重置时间；为保护隔离进程，同一时间仅串行执行一个查询。",
              "Manually query remaining model quota and reset times per account. Queries run sequentially in isolated systemd cgroups.",
            )}
          </p>
        </div>

        <div className="quota-section-actions">
          {batchProgress ? (
            <button
              type="button"
              className="button small danger"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
            >
              <Square size={11} />
              <span>
                {t(
                  `停止批量 (${batchProgress.current}/${batchProgress.total})`,
                  `Stop (${batchProgress.current}/${batchProgress.total})`,
                )}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="button small"
              disabled={queryable.length === 0 || queryingName !== null}
              onClick={() => void queryAllSequential()}
            >
              <Play size={12} />
              <span>
                {t(
                  `依次查询全部 (${queryable.length})`,
                  `Query all (${queryable.length})`,
                )}
              </span>
            </button>
          )}
        </div>
      </div>

      {query.isError && (
        <div className="inline-error" role="alert">
          {query.error.message}
        </div>
      )}

      {!query.isError && profiles.length === 0 && !query.isPending && (
        <p className="muted-note">
          {t(
            "尚未配置账号出口，请先在「端口分配」标签页中添加账号。",
            "No account endpoints configured yet. Add them in the Endpoints tab.",
          )}
        </p>
      )}

      <div className="profile-grid">
        {profiles.map((p, index) => (
          <QuotaCard
            key={p.name}
            profile={p}
            index={index}
            queryingName={queryingName}
            error={errorsByName[p.name] || ""}
            onQuery={queryOne}
          />
        ))}
      </div>

      <p className="footnote-line">
        {t(
          "查询结果保存在数据库，刷新页面后仍保留；仅手动查询会更新额度。查询需要 Linux、Python 3 与系统级 systemd。",
          "Results are saved in the database and survive page refreshes. Only manual queries update quota. Requires Linux, Python 3 and system systemd.",
        )}
      </p>
    </section>
  );
}
