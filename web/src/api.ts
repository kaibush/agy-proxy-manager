export interface ProxyStatus {
  version: string;
  running: boolean;
  nodes: number;
  sources: number;
  verified: number;
  selected: string;
  port: number;
  active_jobs: number;
}
export interface ProxyNode {
  id: string;
  key: string;
  name: string;
  subscription: string;
  source_id: number;
  delay_ms: number | null;
  status: string;
  model: string;
  checked_at: string | null;
  probed_at: string | null;
  selected: boolean;
}
export interface Source {
  id: number;
  name: string;
  count: number;
  updated_at: string;
  remote: boolean;
  exclude_pattern: string;
}
export interface Job {
  id: string;
  type: "test" | "probe" | "best";
  status: string;
  total: number;
  completed: number;
  passed: number;
  error: string;
  created_at: string;
  finished_at: string | null;
}
export interface Settings {
  core: string;
  agy: string;
  model: string;
  port: number;
  controller_port: number;
  proxy_bind: string;
  jobs: number;
  timeout: number;
  probe_url: string;
}
export interface Attempt {
  ok: boolean;
  status: string;
  seconds: number;
  response: string;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export const apiURL = (path: string) =>
  new URL("api" + path, document.baseURI).pathname;

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(apiURL(path), {
    ...options,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path != "/login")
      window.dispatchEvent(new Event("unauthorized"));
    throw new ApiError(data.error || response.statusText, response.status);
  }
  return data as T;
}
export const post = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) });
export const safeDelay = (value: number | null) =>
  value && value > 0 ? value : Number.POSITIVE_INFINITY;
export function filterNodes(
  nodes: ProxyNode[],
  search: string,
  source: string,
  verified: boolean,
) {
  return nodes.filter(
    (n) =>
      (!verified || n.status === "verified") &&
      (!source || n.subscription === source) &&
      `${n.name} ${n.subscription}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
}
