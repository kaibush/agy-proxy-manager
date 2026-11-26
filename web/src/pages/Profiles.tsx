import { ProfileQuota } from "./ProfileQuota";
import { ProfileUsage } from "./ProfileUsage";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavLink, useLocation } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Loader2 } from "lucide-react";
import { api, type ProfileStatus } from "../api";
import { useApp } from "../context";
import { CopyButton, PageTitle, SignalMeter } from "../components/ui";
import { Slots } from "./Slots";
import { ProfileRemoteControl } from "./ProfileRemoteControl";

const ACCOUNT_TONES = ["amber", "sky", "peach", "mint", "cyan"] as const;

export function accountTone(index: number) {
  return ACCOUNT_TONES[index % ACCOUNT_TONES.length];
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

export function ProfileOverview() {
  const { t, nodes, probeNode, probingIds } = useApp();
  const location = useLocation();
  const onProfilesPage = location.pathname.startsWith("/profiles");
  const nodeByKey = useMemo(
    () => new Map(nodes.map((n) => [n.key, n])),
    [nodes],
  );
  const query = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    refetchInterval: 5000,
  });

  return (
    <section className="section-block" id="profiles-overview">
      <div className="section-bar">
        <div>
          <h2>{t("AGY 账号与代理", "AGY accounts and proxies")}</h2>
          <p>
            {t(
              "每 5 秒刷新。代理监听、AGY 进程和登录凭据分别检查；凭据存在不代表登录仍有效。",
              "Refreshes every 5 seconds. Listener, AGY processes and credentials are checked separately.",
            )}
          </p>
        </div>
        {!onProfilesPage && (
          <NavLink className="text-action" to="/profiles">
            {t("管理账号出口", "Manage endpoints")}
            <ArrowUpRight size={14} />
          </NavLink>
        )}
      </div>

      {query.isPending && (
        <p className="muted-note">{t("正在读取状态…", "Loading status…")}</p>
      )}

      {query.isError ? (
        <div className="inline-error" role="alert">
          {t("状态读取失败：", "Status unavailable: ")}
          {query.error.message}
        </div>
      ) : (
        <div className="profile-grid">
          {query.data?.map((p, index) => {
            const remoteRunning = p.remote_control?.state === "running";
            const active = p.sessions + p.daemons > 0 || remoteRunning;
            const observable = p.process_observable || remoteRunning;
            const methodLabel = authMethodLabel(p.auth_method, t);
            const tone = accountTone(index);
            return (
              <article
                className={`profile-status-card card-tone-${tone}`}
                key={p.name}
              >
                <div className="profile-card-head">
                  <div className="profile-title-group">
                    <span
                      className={`profile-avatar mono tone-${tone}`}
                      aria-hidden="true"
                    >
                      {p.name.slice(-1).toUpperCase()}
                    </span>
                    <h3 className="mono">{p.name}</h3>
                    <span className="port-inline mono">
                      <span
                        className={`status-dot ${p.listening ? "live" : ""}`}
                      />
                      :{p.port}
                    </span>
                  </div>

                  <span
                    className={`badge ${observable && active ? "good" : "neutral"}`}
                  >
                    <span className="badge-dot" />
                    {!observable
                      ? t("运行状态未知", "Process status unknown")
                      : active
                        ? t("AGY 运行中", "AGY running")
                        : t("AGY 未运行", "AGY stopped")}
                  </span>
                </div>

                <dl className="kv-list">
                  <div className="kv-row">
                    <dt>{t("登录账号", "Account")}</dt>
                    <dd className={p.account_email ? "kv-strong" : ""}>
                      {p.account_email ? (
                        <span className="account-identity">
                          <code className="mono">{p.account_email}</code>
                          {methodLabel && (
                            <span className="auth-method-tag">
                              {methodLabel}
                            </span>
                          )}
                        </span>
                      ) : p.credential === "present" ? (
                        t(
                          "已登录（未记录邮箱）",
                          "Signed in (email unavailable)",
                        )
                      ) : p.credential === "missing" ? (
                        t("未登录", "Not signed in")
                      ) : (
                        t("无法读取", "Unavailable")
                      )}
                    </dd>
                  </div>

                  <div className="kv-row">
                    <dt>{t("实际使用节点", "Live node")}</dt>
                    <dd className="kv-strong">
                      {p.controller_available ? (
                        p.current_node === "REJECT" ? (
                          t(
                            "拒绝连接（未分配有效节点）",
                            "Rejecting (no valid node)",
                          )
                        ) : (
                          <span className="endpoint-copy-group">
                            <span>{p.current_node}</span>
                            {(() => {
                              const liveNode = nodeByKey.get(p.current_node);
                              if (!liveNode) return null;
                              const isProbing = probingIds.has(liveNode.id);
                              return (
                                <button
                                  type="button"
                                  className="inline-delay-pill mono"
                                  disabled={isProbing}
                                  onClick={() => void probeNode(liveNode.id)}
                                  title={t(
                                    "单击直接测速此节点",
                                    "Click to probe this node",
                                  )}
                                >
                                  {isProbing ? (
                                    <Loader2 size={11} className="spin" />
                                  ) : (
                                    <>
                                      <SignalMeter delay={liveNode.delay_ms} />
                                      <span>
                                        {liveNode.delay_ms
                                          ? `${liveNode.delay_ms}ms`
                                          : t("测速", "Probe")}
                                      </span>
                                    </>
                                  )}
                                </button>
                              );
                            })()}
                          </span>
                        )
                      ) : (
                        t("无法读取内核状态", "Core status unavailable")
                      )}
                    </dd>
                  </div>

                  {(!p.controller_available || p.current_node !== p.node) && (
                    <div className="kv-row">
                      <dt>{t("已保存节点", "Saved node")}</dt>
                      <dd>{p.node || t("未分配", "Unassigned")}</dd>
                    </div>
                  )}

                  <div className="kv-row">
                    <dt>{t("代理入口", "Endpoint")}</dt>
                    <dd>
                      <span className="endpoint-copy-group">
                        <span>
                          <code className="mono">127.0.0.1:{p.port}</code> ·{" "}
                          {p.listening
                            ? t("端口监听中", "Listening")
                            : t("端口未监听", "Not listening")}
                        </span>
                        <CopyButton
                          compact
                          value={`127.0.0.1:${p.port}`}
                          label={t("复制代理地址", "Copy proxy address")}
                          feedback={t(
                            `已复制 ${p.name} 代理地址 127.0.0.1:${p.port}`,
                            `Copied ${p.name} endpoint 127.0.0.1:${p.port}`,
                          )}
                        />
                        <CopyButton
                          value={`export HTTPS_PROXY=http://127.0.0.1:${p.port} HTTP_PROXY=http://127.0.0.1:${p.port} ALL_PROXY=socks5h://127.0.0.1:${p.port}`}
                          label={t("命令", "Env")}
                          feedback={t(
                            `已复制 ${p.name} 环境变量命令`,
                            `Copied ${p.name} proxy export command`,
                          )}
                        />
                      </span>
                    </dd>
                  </div>

                  <div className="kv-row">
                    <dt>{t("登录凭据", "Credentials")}</dt>
                    <dd>
                      {p.credential === "present"
                        ? t(
                            "已保存（有效性未检测）",
                            "Stored (validity unchecked)",
                          )
                        : p.credential === "missing"
                          ? t(
                              "未找到，请运行命令登录",
                              "Not found; run CLI to sign in",
                            )
                          : t("无法读取", "Unavailable")}
                    </dd>
                  </div>

                  <div className="kv-row">
                    <dt>{t("本机 AGY 进程", "Processes")}</dt>
                    <dd>
                      {p.process_observable
                        ? t(
                            `会话 ${p.sessions} · 后台服务 ${p.daemons}`,
                            `Sessions ${p.sessions} · Daemons ${p.daemons}`,
                          )
                        : t(
                            "无法完整检测宿主机进程",
                            "Host processes not fully observable",
                          )}
                    </dd>
                  </div>

                  <div className="kv-row">
                    <dt>HOME</dt>
                    <dd>
                      <code className="mono">{p.home}</code>
                    </dd>
                  </div>
                </dl>

                {p.proxy_mismatches > 0 && (
                  <div className="profile-alert" role="alert">
                    <AlertTriangle size={14} />
                    <span>
                      {t(
                        "发现 AGY 进程代理与此出口不一致，请用对应 Profile 命令重新启动。",
                        "An AGY process uses a different proxy; restart it using the profile command.",
                      )}
                    </span>
                  </div>
                )}
                {onProfilesPage && <ProfileRemoteControl profile={p} />}
              </article>
            );
          })}
        </div>
      )}

      {query.data?.length === 0 && (
        <p className="muted-note">
          {t(
            "尚未配置账号出口，请在下方或设置中添加。",
            "No account endpoints configured. Add them below or in Settings.",
          )}
        </p>
      )}

      {onProfilesPage && (
        <p className="footnote-line">
          {t(
            "远程服务状态反映本机后台进程；在 Remote Control 网站按服务名称连接。停止远程服务会保留登录凭据和交互会话。",
            "Service status reflects the local daemon. Connect by instance name on the Remote Control website. Stopping preserves credentials and interactive sessions.",
          )}
        </p>
      )}
    </section>
  );
}

export function Profiles() {
  const { t } = useApp();
  const scrollTo = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <>
      <PageTitle
        title={t("AGY 账号", "AGY accounts")}
        description={t(
          "管理各账号远程控制服务，查看代理出口、进程状态与本机 Token 统计。",
          "Manage Remote Control services and inspect account exits, runtime status, and local token counters.",
        )}
      >
        <div className="anchor-pills" role="navigation">
          <button
            type="button"
            className="anchor-pill"
            onClick={() => scrollTo("profiles-overview")}
          >
            {t("账号与服务", "Accounts")}
          </button>
          <button
            type="button"
            className="anchor-pill"
            onClick={() => scrollTo("profiles-usage")}
          >
            {t("Token 用量", "Usage")}
          </button>
          <button
            type="button"
            className="anchor-pill"
            onClick={() => scrollTo("profiles-slots")}
          >
            {t("端口分配", "Endpoints")}
          </button>
        </div>
      </PageTitle>
      <ProfileOverview />
      <ProfileQuota />
      <ProfileUsage />
      <Slots />
    </>
  );
}
