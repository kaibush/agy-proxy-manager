import { createContext, useContext } from "react";
import {
  type Job,
  type ProbeResult,
  type ProxyNode,
  type ProxyStatus,
  type Settings,
  type Source,
} from "./api";

export type Lang = "zh" | "en";
export type Translator = (zh: string, en: string) => string;
export type Action = (
  fn: () => Promise<unknown>,
  message?: string,
) => Promise<boolean>;
export interface Context {
  t: Translator;
  lang: Lang;
  status?: ProxyStatus;
  nodes: ProxyNode[];
  sources: Source[];
  jobs: Job[];
  settings?: Settings;
  act: Action;
  busy: boolean;
  submit: (
    type: Job["type"],
    ids?: string[],
    model?: string,
    concurrency?: number,
    sourceId?: number,
  ) => Promise<boolean>;
  openImport: () => void;
  probeNode: (id: string) => Promise<ProbeResult | null>;
  probeNodesDirect: (ids: string[]) => Promise<void>;
  probingIds: Set<string>;
  flashedIds: Set<string>;
  probeFailedIds: Set<string>;
  copyText: (text: string, feedback?: string) => Promise<boolean>;
}
export const AppContext = createContext<Context | null>(null);
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("App context missing");
  return context;
}
export const active = (job: Job) =>
  job.status === "queued" || job.status === "running";
export function timeLabel(value: string | null | undefined, lang: Lang) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
export function statusLabel(status: string, t: Translator) {
  const labels: Record<string, [string, string]> = {
    verified: ["验证可用", "Verified"],
    reachable: ["测速连通", "Reachable"],
    unreachable: ["连接失败", "Unreachable"],
    skipped: ["已跳过", "Skipped"],
    location_restricted: ["地区限制", "Location restricted"],
    request_failed: ["请求失败", "Request failed"],
    test_failed: ["测试失败", "Test failed"],
    timeout: ["连接超时", "Timed out"],
    untested: ["尚未验证", "Not tested"],
    queued: ["等待中", "Queued"],
    running: ["进行中", "Running"],
    succeeded: ["已完成", "Completed"],
    failed: ["任务失败", "Failed"],
    cancelled: ["已取消", "Cancelled"],
    interrupted: ["已中断", "Interrupted"],
  };
  return labels[status] ? t(...labels[status]) : status;
}
