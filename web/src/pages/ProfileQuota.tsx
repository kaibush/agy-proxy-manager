import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ProfileStatus } from "../api";
import { useApp, timeLabel } from "../context";

interface Quota {
  name: string;
  email?: string;
  plan_tier?: string;
  checked_at: string;
  freshness: string;
  quota: Record<
    string,
    {
      remaining_fraction?: number;
      remaining_amount?: number;
      reset_time?: string;
      disabled?: boolean;
    }
  >;
}
function QuotaCard({ profile }: { profile: ProfileStatus }) {
  const { t, lang } = useApp();
  const [result, setResult] = useState<Quota>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      setResult(
        await api<Quota>(`/slots/${encodeURIComponent(profile.name)}/quota`, {
          method: "POST",
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="profile-status-card card-tone-sky">
      <div className="profile-card-head">
        <h3>{profile.name}</h3>
        <button
          className="button small"
          disabled={busy || profile.credential !== "present"}
          onClick={refresh}
        >
          {busy ? t("查询中…", "Querying…") : t("查询额度", "Query quota")}
        </button>
      </div>
      <p>
        {result?.email || profile.account_email} {result?.plan_tier}
      </p>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {result && (
        <>
          <dl className="kv-list tabular">
            {Object.entries(result.quota)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, b]) => (
                <div className="kv-row" key={key}>
                  <dt>{key}</dt>
                  <dd>
                    {b.disabled
                      ? t("不可用", "Disabled")
                      : b.remaining_fraction !== undefined
                        ? `${(b.remaining_fraction * 100).toFixed(2)}%`
                        : (b.remaining_amount ?? "—")}
                    <small className="mono">
                      {b.reset_time && !b.reset_time.startsWith("1970-01-01")
                        ? ` · ${timeLabel(b.reset_time, lang)}`
                        : ""}
                    </small>
                  </dd>
                </div>
              ))}
          </dl>
          <p className="footnote-line">
            {t(
              "已请求刷新，后端实时性未确认",
              "Refresh requested; backend freshness unconfirmed",
            )}{" "}
            · {timeLabel(result.checked_at, lang)}
          </p>
        </>
      )}
    </article>
  );
}
export function ProfileQuota() {
  const { t } = useApp();
  const query = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    staleTime: 5000,
  });
  return (
    <section className="section-block" id="profiles-quota">
      <div className="section-bar">
        <div>
          <h2>{t("账号剩余额度", "Remaining account quota")}</h2>
          <p>
            {t(
              "手动查询模型组剩余额度及重置时间；需要 Linux、Python 3 和系统级 systemd。",
              "Query remaining model quota and reset times. Requires Linux, Python 3 and system systemd.",
            )}
          </p>
        </div>
      </div>
      {query.isError && (
        <div className="inline-error" role="alert">
          {query.error.message}
        </div>
      )}
      <div className="profile-grid">
        {query.data?.map((p) => (
          <QuotaCard key={p.name} profile={p} />
        ))}
      </div>
    </section>
  );
}
