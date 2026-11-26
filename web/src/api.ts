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
  protocol?: string;
  source_id: number;
  delay_ms: number | null;
  status: string;
  model: string;
  checked_at: string | null;
  probed_at: string | null;
  selected: boolean;
}
export interface ProbeResult {
  id: string;
  delay_ms: number | null;
  probed_at: string;
  ok: boolean;
  error?: string;
}
export interface Source {
  id: number;
  name: string;
  count: number;
  updated_at: string;
  remote: boolean;
  exclude_pattern: string;
}
export interface SourceDetail extends Source {
  url: string;
  content: string;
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

export function protocolLabel(protocol?: string) {
  if (!protocol) return "";
  const map: Record<string, string> = {
    ss: "SS",
    ssr: "SSR",
    vmess: "VMess",
    vless: "VLESS",
    trojan: "Trojan",
    hysteria: "HY1",
    hysteria2: "HY2",
    tuic: "TUIC",
    wireguard: "WG",
    socks5: "SOCKS5",
    http: "HTTP",
    anytls: "AnyTLS",
  };
  return map[protocol.toLowerCase()] || protocol.toUpperCase();
}

export interface RegionInfo {
  code: string;
  zh: string;
  en: string;
}

const REGION_RULES: Array<[RegExp, RegionInfo]> = [
  [/香港|🇭🇰|\bhk\b|hong\s*kong/i, { code: "HK", zh: "香港", en: "HK" }],
  [/台湾|台灣|🇹🇼|\btw\b|taiwan|taipei/i, { code: "TW", zh: "台湾", en: "TW" }],
  [/日本|🇯🇵|\bjp\b|japan|tokyo|osaka/i, { code: "JP", zh: "日本", en: "JP" }],
  [/新加坡|狮城|🇸🇬|\bsg\b|singapore/i, { code: "SG", zh: "新加坡", en: "SG" }],
  [
    /美国|美國|🇺🇸|\bus\b|usa|united\s*states|los\s*angeles|san\s*jose|silicon|seattle|new\s*york|dallas|chicago|miami|phoenix/i,
    { code: "US", zh: "美国", en: "US" },
  ],
  [/韩国|韓國|🇰🇷|\bkr\b|korea|seoul/i, { code: "KR", zh: "韩国", en: "KR" }],
  [
    /英国|英國|🇬🇧|\buk\b|\bgb\b|london|united\s*kingdom/i,
    { code: "UK", zh: "英国", en: "UK" },
  ],
  [
    /德国|德國|🇩🇪|\bde\b|germany|frankfurt/i,
    { code: "DE", zh: "德国", en: "DE" },
  ],
  [
    /意大利|義大利|🇮🇹|\bit\b|italy|milan|rome/i,
    { code: "IT", zh: "意大利", en: "IT" },
  ],
  [/法国|法國|🇫🇷|\bfr\b|france|paris/i, { code: "FR", zh: "法国", en: "FR" }],
  [
    /荷兰|荷蘭|🇳🇱|\bnl\b|netherlands|amsterdam/i,
    { code: "NL", zh: "荷兰", en: "NL" },
  ],
  [
    /加拿大|🇨🇦|\bca\b|canada|toronto|vancouver|montreal/i,
    { code: "CA", zh: "加拿大", en: "CA" },
  ],
  [
    /澳大利亚|澳洲|🇦🇺|\bau\b|australia|sydney/i,
    { code: "AU", zh: "澳洲", en: "AU" },
  ],
];

export function detectRegion(name: string): RegionInfo | null {
  for (const [pattern, info] of REGION_RULES) {
    if (pattern.test(name)) return info;
  }
  return null;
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
