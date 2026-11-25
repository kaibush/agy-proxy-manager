# Architecture

Inspired by New API's separated HTTP, middleware, service and persistence layers. The manager is a single Go executable with embedded React assets; Mihomo is a separately supervised forwarding process.

```mermaid
flowchart LR
  Browser[React dashboard] --> API[Gin router and auth]
  CLI[Go CLI] --> API
  API --> Engine[Service engine]
  Engine --> DB[(SQLite / GORM)]
  Engine --> Core[Mihomo supervisor]
  Engine --> Jobs[Persistent job workers]
  Engine --> Remote[Per-profile systemd services]
  Remote --> AGY
  Jobs --> Isolated[Independent test cores and AGY]
  AGY[Host AGY] --> Core
  Core --> Node[Selected upstream node]
```

| Package | Responsibility |
| --- | --- |
| `cmd/agy-proxy` | CLI, Web server, process lifecycle |
| `common` | Configuration, private writes, portable process behavior |
| `router`, `middleware`, `controller` | SPA routing, administrator setup, password/session security, HTTP handlers |
| `service` | Imports, migrations, core supervision, jobs, startup installation |
| `model` | Relational GORM models and SQLite persistence |
| `web` | React/TypeScript dashboard and embedded build assets |

Frontend modules separate `pages/`, `components/`, `layout/`, shared context and the typed API client.
| `docker` | Container entrypoint and third-party license material |

SQLite stores sources, raw node configuration, latency, model verification attempts, selected node, settings and jobs. Public API responses omit node credentials, private subscription URLs and controller secrets. WAL supports reads while tasks update results. Data is application-owned and is never stored in the source tree by default.

The operation mutex prevents settings/import/selection changes during conflicting jobs. Imports validate a candidate configuration before replacing source rows, then restart the core if needed; failures restore prior data/configuration. Core startup restores SQLite selection rather than trusting stale Mihomo cache. Its supervisor restarts unexpectedly terminated cores.

On root Linux hosts, Remote Control uses independently named systemd system services for each configured profile. Each runs the installed AGY `remote-control serve` entry point with its own HOME/XDG and proxy environment, preserving the instance name in AGY's existing profile configuration. Start/restart enables boot startup; stop disables it. These daemons outlive the desktop and manager. Ownership markers prevent overwriting other units, and active or boot-enabled services must be stopped before changing their profile name/port or removing the slot. API responses expose local service state and instance names, without token contents or daemon logs.

Jobs are asynchronous and durable. A bounded pool allocates separate loopback proxy/controller ports and core work directories per worker. Production traffic remains on the selected main node. Cancellation terminates worker processes. On service restart, unfinished jobs become interrupted; requests are not silently replayed.

Web auth uses a singleton administrator stored in SQLite with a bcrypt password hash (cost 12), expiring HttpOnly SameSite cookies, per-IP and global attempt limits, and Origin validation. First-time setup requires the private local initialization token. Token login is disabled for the browser; CLI requests continue to use bearer authentication. The controller has its own secret and loopback-only binding. HTTPS reverse proxies should keep backend ports private; default deployment is localhost.

Containers bind the proxy on their own network interface and publish only host loopback. Neither native nor container operation enables TUN, global proxies or transparent routing. The manager injects proxy environment variables only into the AGY child process.

Go was chosen for portable binaries, process supervision and concurrent work. Network/model latency dominates verification speed; no unsupported throughput claims are made. AGY executable/model/account configuration remains external and platform-specific.
