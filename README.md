# AGY Proxy Manager

A standalone proxy manager for Antigravity CLI: Go backend, embedded React dashboard, SQLite storage, and an independently managed Mihomo core. Inspired by the layered architecture of [New API](https://github.com/QuantumNous/new-api); this is a separate project, not a fork.

[中文说明](docs/README.zh-CN.md) · [Architecture](docs/architecture.md) · [Docker deployment](docs/docker.md) · [Contributing](CONTRIBUTING.md)

## Screenshots

All screenshots below are rendered with synthetic demo data (no real accounts, subscriptions, or host data).

| Workspace Overview | Proxy Nodes & Per-Account Exits |
| --- | --- |
| ![Workspace overview](docs/screenshots/dashboard.png) | ![Proxy nodes](docs/screenshots/nodes.png) |

| AGY Accounts & Remote Control | Remaining Model Quota |
| --- | --- |
| ![AGY accounts and remote control](docs/screenshots/profiles.png) | ![Remaining model quota](docs/screenshots/quota.png) |

## Features

- Import subscriptions, Clash YAML/provider files, Base64 lists, and SS/VMess/VLESS/Trojan/Hysteria2 URIs. Update and delete sources through the dashboard.
- Filter and sort nodes by measured latency; distinguish connectivity from actual AGY model access.
- Delete individual or selected nodes, remove subscriptions, and delete or clear finished task records. Deleting the final node stops the proxy; clearing task history preserves node results and active tasks. Subscription updates or reimports may restore deleted nodes.
- Concurrent verification with isolated worker proxies, persistent jobs, progress updates and cancellation. Each verified node completes two real `hi` requests.
- Switch nodes, start/stop the proxy, configure models and executables, and preserve the selected node across restarts.
- Start, stop and restart each profile's AGY Remote Control service with a custom instance name. Independent boot-enabled systemd services continue after the desktop exits (root Linux host required; [usage](docs/README.zh-CN.md#在面板管理-agy-remote-control)).
- Chinese/English responsive dashboard, dark mode, first-time administrator setup and account login and authenticated local controller.
- Linux, Windows and macOS support; native startup installation and Docker deployment.

The manager does not configure global proxy variables, TUN, firewall rules or transparent routing. Only applications explicitly using its HTTP/SOCKS port are proxied. AGY is separately installed and authenticated; the project does not redistribute it. No subscriptions or account credentials are embedded in the source.

## Mihomo proxy core

[Mihomo](https://github.com/MetaCubeX/mihomo) is developed and maintained by
**MetaCubeX** and is licensed under **GPL-3.0**. It performs HTTP/SOCKS proxy
forwarding and connects to subscription nodes. This manager starts and configures
Mihomo as a separate process; Mihomo is a third-party component.

For a native installation, download the appropriate OS/CPU release from
[Mihomo releases](https://github.com/MetaCubeX/mihomo/releases), extract it,
make it executable on Linux/macOS, and set its absolute path with
`agy-proxy configure --core /absolute/path/to/mihomo` (use `mihomo.exe` on Windows).
Building the manager alone does not download or install Mihomo.

The Docker build includes Mihomo automatically by copying it from the official
`metacubex/mihomo:v1.19.33` image. See [third-party notices](THIRD_PARTY_NOTICES.md)
for its license and corresponding source.

## Build and run

Requirements: Go 1.25+, Node.js 22.12+ (Node 24 recommended), and a [Mihomo](https://github.com/MetaCubeX/mihomo) executable for your platform.

```sh
cd web
npm ci
npm run build
cd ..
go build -trimpath -o agy-proxy ./cmd/agy-proxy
./agy-proxy configure --core /absolute/path/to/mihomo --agy /absolute/path/to/agy --model YOUR_MODEL_ID
./agy-proxy --web
```

Open `http://127.0.0.1:7910`. In another terminal, run `./agy-proxy token` and use the token once to initialize an administrator username and password (at least 12 characters; at most 72 bytes). Subsequent visits use the username and password. Import a source in the dashboard. Proxy forwarding defaults to `127.0.0.1:7900`; the authenticated controller stays on loopback. Settings and secrets reside in the application's data directory, outside the repository.

Windows uses the same commands with `agy-proxy.exe`, `mihomo.exe` and Windows paths. Default data locations: Linux `$XDG_DATA_HOME/agy-proxy-manager` (or `~/.local/share/agy-proxy-manager`), macOS `~/Library/Application Support/agy-proxy-manager`, Windows `%LOCALAPPDATA%/agy-proxy-manager`. Override with `--data-dir PATH` or `AGY_PROXY_DATA_DIR`.

## CLI

```sh
agy-proxy import --name personal /path/to/subscription.yaml
agy-proxy import --name personal https://example.com/private-subscription
agy-proxy nodes                         # latency-sorted table
agy-proxy nodes --available              # AGY-verified nodes
agy-proxy nodes --json
agy-proxy probe --all --jobs 4           # connectivity and latency
agy-proxy test --all --jobs 4            # actual AGY requests; may take minutes
agy-proxy test                          # current selected node
agy-proxy best                         # verify, then select best successful node
agy-proxy use NODE_ID
agy-proxy run -- -p hi                  # injects configured model and child-only proxy env
agy-proxy start
agy-proxy stop
agy-proxy status
```

Use a valid model ID configured for your AGY installation. Connectivity success alone does not establish regional eligibility or account/model access. Test history reflects the time and model tested; rerun verification when subscriptions or account conditions change. Failed node verification exits with status 2.

The Web service must be running for management commands; `start` and `run` can start it in the background. Global flags precede the command: `agy-proxy --data-dir PATH --listen 127.0.0.1:7910 --web`.

## Startup and migration

```sh
agy-proxy install --scope user
# Linux system service / Windows boot task (requires administrator privileges):
agy-proxy install --scope system
```

Linux user services require a user session or systemd lingering to survive logout. macOS supports user LaunchAgents; Windows user installation starts at login. Keep the installed binary at a stable path.

Explicitly import a Clash Verge directory while the target manager is stopped:

```sh
agy-proxy import-clash --from /path/to/clash-verge-directory
agy-proxy migrate --from /path/to/previous-python-data-directory
```

Local file-provider references are resolved by `import-clash`; browser uploads and CLI imports should contain their nodes directly or use HTTP/inline providers.

These commands copy data into private SQLite storage. Subsequent operation uses the configured independent Mihomo binary and does not contact Clash Verge. Backup your application data before migration.

## Docker

```sh
docker compose up -d --build
docker compose exec agy-proxy agy-proxy token # first-time initialization only
```

The image includes the UI, manager and Mihomo and **provides HTTP and SOCKS proxy forwarding**. Persisted data uses a named volume. Host ports bind to loopback. AGY on the host can use the container proxy; in-container AGY tests require separately mounting a compatible executable and authenticated configuration. See [Docker deployment](docs/docker.md).

To use `agy-proxy` globally on the host after Docker deployment, install this
wrapper in a directory on your `PATH` (for example `/usr/local/bin/agy-proxy`):

```sh
#!/bin/sh
exec docker exec -i agy-proxy-manager agy-proxy "$@"
```

Make it executable with `chmod +x /usr/local/bin/agy-proxy`. You can then run
`agy-proxy status`, `agy-proxy nodes --available`, or `agy-proxy token` from any
directory. The container must be running and your user needs Docker access.
`run` and AGY tests execute inside the container; file arguments use container
paths. Back up an existing native CLI before replacing it. See the
[global CLI installation guide](docs/docker.md#global-agy-proxy-command-on-the-host)
for installation steps, Windows support, and container lifecycle commands.

## Development

```sh
cd web && npm ci && npm run build && npm test
# Install Playwright once: npx playwright install --with-deps chromium
npm run test:ui
cd ..
go test ./...
go vet ./...
```

Native Linux proxy and container forwarding are verified locally. Windows/macOS builds are cross-compiled; CI runs platform tests. Native startup behavior still depends on the platform session and privileges. Go improves packaging and process concurrency; real test duration is primarily network latency and remote model response time, not language speed.

MIT for original project code. Bundled Mihomo has its own GPL licensing; see [third-party notices](THIRD_PARTY_NOTICES.md).

### Administrator access and recovery

The first visitor must provide the local initialization token to create the
single administrator. Initialization is atomic and cannot be repeated. Passwords
are stored as bcrypt hashes (cost 12) in SQLite; the CLI bearer token is separate
from browser login. Login/setup attempts are limited to 8 per minute per client IP
and 60 per minute across the service. Sessions expire after eight hours and are
revoked on logout or service restart. Use HTTPS for remote access.

If the administrator password is lost, stop the service and run
`agy-proxy admin-reset` with its configured data directory, then restart it and
run `agy-proxy token` to initialize a replacement account. This resets only
administrator access and rotates the CLI/initialization token; subscriptions,
nodes and settings remain. The command refuses to run while the Web service
is reachable.
