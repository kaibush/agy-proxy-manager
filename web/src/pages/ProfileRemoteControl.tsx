import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Play, RotateCw, Square } from "lucide-react";
import { post, type ProfileStatus, type RemoteControlStatus } from "../api";
import { useApp } from "../context";

export function ProfileRemoteControl({ profile }: { profile: ProfileStatus }) {
  const { t } = useApp();
  const client = useQueryClient();
  const remote = profile.remote_control;
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? (remote?.name || profile.name);
  const mutation = useMutation({
    mutationFn: (action: "start" | "stop" | "restart") =>
      post<RemoteControlStatus>(
        `/slots/${encodeURIComponent(profile.name)}/remote-control/${action}`,
        action === "stop" ? {} : { name: name.trim() },
      ),
    onSuccess: (status) => {
      client.setQueryData<ProfileStatus[]>(["profile-status"], (rows) =>
        rows?.map((row) =>
          row.name === profile.name ? { ...row, remote_control: status } : row,
        ),
      );
      setDraft(null);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["profile-status"] }),
  });
  const labels: Record<string, string> = {
    running: t("运行中", "Running"),
    stopped: t("已停止", "Stopped"),
    activating: t("启动中 / 重试中", "Starting / retrying"),
    deactivating: t("停止中", "Stopping"),
    failed: t("启动失败", "Failed"),
    external: t("由命令行运行", "Started outside the panel"),
    unknown: t("状态未知", "Unknown"),
  };
  const state = remote?.state ?? "unknown";
  const running = ["running", "activating", "deactivating"].includes(state);
  const blocked =
    mutation.isPending || !remote?.available || state === "external";
  const cannotStart =
    blocked ||
    !name.trim() ||
    !profile.listening ||
    profile.credential !== "present";
  const savedName = remote?.name || profile.name;
  const dirtyName =
    draft !== null && draft.trim() !== "" && draft.trim() !== savedName;
  const badgeTone =
    state === "running"
      ? "good"
      : state === "activating" || state === "deactivating"
        ? "live"
        : state === "failed"
          ? "danger"
          : state === "external"
            ? "warn"
            : "neutral";

  return (
    <div className="profile-remote-control">
      <div className="profile-remote-head">
        <h4>{t("远程控制服务", "Remote Control service")}</h4>
        <span className={`badge ${badgeTone}`}>
          <span className="badge-dot" />
          {labels[state] ?? labels.unknown}
        </span>
      </div>
      <label className="field">
        <span className="slot-label-row">
          <span>{t("服务名称", "Instance name")}</span>
          {running && remote?.managed && dirtyName && (
            <span className="remote-dirty-tag">
              {t("修改待重启生效", "Restart to apply")}
            </span>
          )}
        </span>
        <input
          value={name}
          onChange={(event) => {
            setDraft(event.target.value);
            mutation.reset();
          }}
          maxLength={100}
          disabled={blocked}
          aria-label={t(
            `${profile.name} 服务名称`,
            `${profile.name} instance name`,
          )}
          placeholder={profile.name}
        />
      </label>
      <div className="profile-remote-bar">
        <div className="profile-remote-actions">
          <button
            className="button small primary"
            disabled={cannotStart || running}
            onClick={() => mutation.mutate("start")}
          >
            <Play size={13} />
            {t("启动", "Start")}
          </button>
          <button
            className="button small"
            disabled={
              blocked || !remote?.managed || (!running && !remote.enabled)
            }
            onClick={() => mutation.mutate("stop")}
          >
            <Square size={13} />
            {t("停止", "Stop")}
          </button>
          <button
            className={`button small ${running && remote?.managed && dirtyName ? "primary" : ""}`}
            disabled={cannotStart || !remote?.managed}
            onClick={() => mutation.mutate("restart")}
          >
            <RotateCw
              size={13}
              className={
                mutation.isPending && mutation.variables === "restart"
                  ? "spin"
                  : ""
              }
            />
            {t("重启", "Restart")}
          </button>
        </div>
        <a
          className="text-action profile-remote-link"
          href="https://antigravity.google.com"
          target="_blank"
          rel="noreferrer"
        >
          {t("打开 Remote Control", "Open Remote Control")}
          <ExternalLink size={12} />
        </a>
      </div>
      {mutation.isPending && (
        <p className="profile-remote-note" role="status">
          {t("正在操作远程服务…", "Updating service…")}
        </p>
      )}
      {mutation.isError && (
        <p className="inline-error profile-remote-error" role="alert">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && (
        <p className="profile-remote-note" role="status">
          {mutation.variables === "stop"
            ? t(
                "已停止，并关闭开机启动。",
                "Stopped and boot startup disabled.",
              )
            : mutation.variables === "restart"
              ? t(
                  "已提交重启，服务名称已保存。",
                  "Restart requested and instance name saved.",
                )
              : t(
                  "已提交启动，服务名称已保存。",
                  "Start requested and instance name saved.",
                )}
        </p>
      )}
      {remote?.reason && <p className="profile-remote-note">{remote.reason}</p>}
      {state === "external" && (
        <p className="profile-remote-note">
          {t(
            "请先用原命令停止此远程服务，再由面板启动。",
            "Stop the existing daemon with its original command before starting it here.",
          )}
        </p>
      )}
      {remote?.available && state !== "external" && (
        <p className="profile-remote-note">
          {!profile.listening
            ? t("请先启动代理。", "Start the proxy first.")
            : profile.credential !== "present"
              ? t(
                  "请先用对应 Profile 命令登录。",
                  "Sign in using this profile's CLI command first.",
                )
              : remote.enabled
                ? t(
                    "已启用开机启动；修改名称后点击重启生效。",
                    "Boot startup enabled. Restart to apply a name change.",
                  )
                : t(
                    "启动后随系统开机运行，桌面退出不影响此服务。",
                    "Starts at boot after activation and continues when the desktop exits.",
                  )}
        </p>
      )}
    </div>
  );
}
