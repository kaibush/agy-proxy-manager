# Docker deployment

The image includes the Go manager, embedded React frontend, and a separate official Mihomo binary. It can forward HTTP and SOCKS proxy traffic without AGY installed. It does not enable system proxy, TUN, transparent routing, privileged mode or host networking.

## Start

```sh
docker compose up -d --build
docker compose exec agy-proxy agy-proxy token
```

Open `http://127.0.0.1:7910` and create the administrator username and password using the initialization token from the second command. Import your subscriptions in the browser. The named `agy-data` volume persists configuration, selected node and job history across container restarts.

If a local manager already owns port 7900, stop that service before starting this Compose deployment, or change the host side of the proxy mapping (for example `127.0.0.1:7901:7900`). Do not run two proxy instances on the same host port.

## Global `agy-proxy` command on the host

Docker deployment can also provide a global host command, so you can type
`agy-proxy status` from any directory. Docker does not install this host wrapper
automatically. On Linux/macOS, save the following script as `agy-proxy`:

```sh
#!/bin/sh
exec docker exec -i agy-proxy-manager agy-proxy "$@"
```

Install it into a directory on your `PATH`:

```sh
sudo install -m 755 ./agy-proxy /usr/local/bin/agy-proxy
agy-proxy status
agy-proxy nodes --available
agy-proxy use NODE_ID
agy-proxy token
```

If this path already contains a native manager binary or wrapper, back it up
before replacing it. The container must be running, and your user must have
permission to run Docker. `agy-proxy-manager` is the container name in the supplied
Compose file; update the wrapper if you rename it. This wrapper uses the container
name directly and works without changing to the Compose directory. It forwards
arguments and the command's exit status; CLI and Web use the same container data.

On Windows, save this as `agy-proxy.cmd` in a directory on your `PATH`:

```bat
@echo off
docker exec -i agy-proxy-manager agy-proxy %*
exit /b %errorlevel%
```

`agy-proxy run -- -p hi` and `agy-proxy test` execute AGY **inside the container**
and require its Linux executable and login configuration to be installed or
mounted there. File paths passed to commands such as `import` and `configure`
refer to container paths; mount host files before using them. To run AGY on the
host, use the host AGY command with the mapped proxy port as shown below.

`agy-proxy start`/`stop` control the Mihomo proxy process; use `docker compose
up -d`/`docker compose down` to manage the container itself. Commands that require
the Web service to be stopped, such as `admin-reset` or offline migration, need
an offline maintenance container with the same data volume; the running-container
wrapper is for online management.

## Host AGY

The host can use the container proxy directly:

```sh
HTTPS_PROXY=http://127.0.0.1:7900 /path/to/agy --model YOUR_MODEL_ID -p hi
```

On PowerShell, set the variable for AGY and restore its previous value afterwards:

```powershell
$previousProxy = $env:HTTPS_PROXY
try {
  $env:HTTPS_PROXY = 'http://127.0.0.1:7900'
  & 'C:\Tools\agy.exe' --model YOUR_MODEL_ID -p hi
} finally {
  $env:HTTPS_PROXY = $previousProxy
}
```

The proxy forwarding service is available independently of AGY. The Web panel's actual AGY tests execute inside the container, so they additionally require a compatible Linux AGY binary and its authenticated configuration.

## AGY verification inside the container

AGY is not redistributed. Prepare a copy of its configuration that UID 10001 can read and refresh; do not change permissions on your original account files.

Example additional Compose file:

```yaml
services:
  agy-proxy:
    volumes:
      - /absolute/path/to/linux-agy:/usr/local/bin/agy:ro
      - /absolute/path/to/copied-agy-config:/home/agy/.config/antigravity:rw
```

Start with `docker compose -f compose.yaml -f compose.agy.yaml up -d`. Configure the model and AGY executable path in Settings. AGY may need additional workspace/account files depending on its release. Its executable and config must be usable by UID 10001; the account config mount is writable because authentication refresh may update it. A Windows/macOS host binary cannot run in this Linux container; host AGY can still use the proxy port without being mounted.

## Other containers

Applications on the same Compose `agy` network can use `http://agy-proxy:7900`. Set proxy variables on the application that needs them, not globally on the Docker host.

The proxy binds `0.0.0.0` **inside** the container. Compose publishes it to host loopback only, while the controller remains authenticated on container loopback and is not published. No `NET_ADMIN` capability is needed. If exposing the Web panel remotely, use an HTTPS reverse proxy and keep the backend port private.

## Logs, health and updates

```sh
docker compose logs -f --tail=100
docker compose exec agy-proxy agy-proxy status
docker compose restart
docker compose down                 # preserves named volume
docker compose up -d --build
```

The health check measures Web-service availability. The panel separately shows whether proxy forwarding is running. Jobs interrupted by a restart are retained with an interrupted status; they are not silently replayed against your account. The proxy restores the saved node when it starts.

The image pins the official Mihomo release. Override `MIHOMO_IMAGE` at build time if needed; third-party licensing details are in `THIRD_PARTY_NOTICES.md` and bundled in the image.

### Reverse proxy under a subpath

The Web UI also supports a prefix such as `/agy-proxy/`. Strip the prefix
before forwarding and set `X-Forwarded-Prefix`; the backend accepts this header
only from loopback connections. Assets, browser routes, API requests and live
events use the supplied prefix. Direct access at `/` continues to work.

For Caddy on the same host:

```caddyfile
redir /agy-proxy /agy-proxy/ 308
handle_path /agy-proxy/* {
    reverse_proxy 127.0.0.1:7910 {
        header_up X-Forwarded-Prefix /agy-proxy
        flush_interval -1
    }
}
```

When Caddy runs on the host and this application runs in Docker, use a host
network deployment on Linux for this loopback-only header, or serve the UI at
the domain root. The default bridged Compose deployment does not qualify as
a loopback proxy.
