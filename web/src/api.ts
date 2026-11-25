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
export interface Verification {
  profile: string;
  model: string;
  status: string;
  checked_at: string;
}
export interface ProxyNode {
  verified_profile?: string;
  verifications?: Verification[] | null;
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
  profile?: string;
  id: string;
  type: "test" | "probe" | "best";
  status: string;
  total: number;
  completed: number;
  passed: number;
  model?: string;
  concurrency?: number;
  sources?: string[];
  error: string;
  created_at: string;
  finished_at: string | null;
}
export interface JobItem {
  node_id: string;
  name: string;
  subscription: string;
  state: string;
  ok: boolean;
  delay_ms?: number | null;
  error?: string;
  attempts?: Attempt[];
  updated_at?: string;
}
export interface JobDetail {
  job: Job;
  items: JobItem[];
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

export interface ProfileStatus {
  name: string;
  port: number;
  node: string;
  home: string;
  current_node: string;
  controller_available: boolean;
  listening: boolean;
  credential: string;
  account_email?: string;
  auth_method?: string;
  process_observable: boolean;
  sessions: number;
  daemons: number;
  proxy_mismatches: number;
  remote_control?: RemoteControlStatus;
}

export interface RemoteControlStatus {
  name: string;
  unit: string;
  state: string;
  managed: boolean;
  available: boolean;
  enabled: boolean;
  reason?: string;
}
