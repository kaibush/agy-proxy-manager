import { ProfileUsage } from "./ProfileUsage";
import { useQuery } from "@tanstack/react-query";
import { NavLink } from "react-router-dom";
import { api, type ProfileStatus } from "../api";
import { useApp } from "../context";
import { PageTitle } from "../components/ui";
import { Slots } from "./Slots";

export function ProfileOverview() {
  const { t } = useApp();
  const query = useQuery({
    queryKey: ["profile-status"],
    queryFn: () => api<ProfileStatus[]>("/slots/status"),
    refetchInterval: 5000,
  });
  return (
    <section className="config-card profile-overview">
      <div className="profile-heading">
        <h2>{t("AGY 账号与代理", "AGY accounts and proxies")}</h2>
        <NavLink to="/profiles">
          {t("管理账号出口", "Manage endpoints")} →
        </NavLink>
      </div>
      <p>
        {t(
          "每 5 秒刷新。代理监听、AGY 进程和登录凭据分别检查；凭据存在不代表登录仍有效。",
          "Refreshes every 5 seconds. Listener, AGY processes and credentials are checked separately; stored credentials do not confirm a valid login.",
        )}
      </p>
      {query.isPending && <p>{t("正在读取状态…", "Loading status…")}</p>}
      {query.isError ? (
        <p role="alert">
          {t("状态读取失败：", "Status unavailable: ")}
          {query.error.message}
        </p>
      ) : (
        <div className="profile-grid">
          {query.data?.map((p) => {
            const active = p.sessions + p.daemons > 0;
            return (
              <article className="profile-status-card" key={p.name}>
                <div className="profile-heading">
                  <h3>{p.name}</h3>
                  <span
                    className={`badge ${p.process_observable && active ? "good" : "neutral"}`}
                  >
                    <span className="badge-dot" />
                    {!p.process_observable
                      ? t("运行状态未知", "Process status unknown")
                      : active
                        ? t("AGY 运行中", "AGY running")
                        : t("AGY 未运行", "AGY stopped")}
                  </span>
                </div>
                <dl>
                  <dt>{t("代理入口", "Proxy endpoint")}</dt>
                  <dd>
                    <code>127.0.0.1:{p.port}</code> ·{" "}
                    {p.listening
                      ? t("端口监听中", "Listening")
                      : t("端口未监听", "Not listening")}
                  </dd>
                  <dt>{t("实际使用节点", "Live selected node")}</dt>
                  <dd>
                    {p.controller_available
                      ? p.current_node === "REJECT"
                        ? t(
                            "拒绝连接（未分配有效节点）",
                            "Rejecting (no valid node)",
                          )
                        : p.current_node
                      : t("无法读取内核状态", "Core status unavailable")}
                  </dd>
                  {(!p.controller_available || p.current_node !== p.node) && (
                    <>
                      <dt>{t("已保存节点", "Saved node")}</dt>
                      <dd>{p.node || t("未分配", "Unassigned")}</dd>
                    </>
                  )}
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
                  <dt>{t("本机 AGY 进程", "Local AGY processes")}</dt>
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
                  <dt>HOME</dt>
                  <dd>
                    <code>{p.home}</code>
                  </dd>
                </dl>
                {p.proxy_mismatches > 0 && (
                  <p role="alert">
                    {t(
                      "发现 AGY 进程代理与此出口不一致，请用对应 Profile 命令重新启动。",
                      "An AGY process uses a different proxy; restart it using the profile command.",
                    )}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
      {query.data?.length === 0 && (
        <p>
          {t(
            "尚未配置账号出口，请在下方或设置中添加。",
            "No account endpoints configured. Add them below or in Settings.",
          )}
        </p>
      )}
      <p>
        {t(
          "端口监听不等于外网连通；AGY 未运行不影响登录凭据保存，执行 agy1 / agy2 / agy3 即可启动。",
          "A listening port does not confirm internet connectivity. Stopped AGY retains its credentials; run agy1 / agy2 / agy3 to start.",
        )}
      </p>
    </section>
  );
}
export function Profiles() {
  const { t } = useApp();
  return (
    <>
      <PageTitle
        title={t("AGY 账号", "AGY accounts")}
        description={t(
          "查看各账号实际出口、运行状态与独立配置。",
          "Inspect each account's live proxy, runtime status and isolated configuration.",
        )}
      />
      <ProfileOverview />
      <ProfileUsage />
      <Slots />
    </>
  );
}
