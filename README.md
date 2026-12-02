# AGY Proxy Manager

独立的 AGY 代理管理器：Go 后端、React + TypeScript 前端、SQLite 持久化，单独管理 Mihomo。参考 New API 的分层架构，非其分叉。

[English](docs/README.en.md) · [架构](docs/architecture.md) · [Docker 部署](docs/docker.md) · [参与贡献](CONTRIBUTING.md)

支持导入订阅链接、Clash YAML、provider 配置和常见节点 URI；支持节点搜索、订阅筛选、延迟排序、切换节点、并发真实 AGY 测试、任务进度与取消。中文/英文、亮色/暗色和移动端界面均已提供。

节点页支持单个和批量删除，订阅页支持删除订阅及其节点，包括最后一个订阅；删空节点会停止代理。任务页支持删除单条已结束记录和清空所有已结束记录，保留节点测速、验证结果与进行中的任务。删除节点后，更新订阅或重新导入可能恢复这些节点。

## 界面预览

以下截图均使用模拟演示数据渲染，不包含任何真实账号、订阅或节点信息。

| 工作空间总览 | 代理节点与多账号出口 |
| --- | --- |
| ![工作空间总览](docs/screenshots/dashboard.png) | ![代理节点](docs/screenshots/nodes.png) |

| AGY 账号与远程控制服务 | 模型剩余额度监控 |
| --- | --- |
| ![AGY 账号与远程控制服务](docs/screenshots/profiles.png) | ![模型剩余额度](docs/screenshots/quota.png) |

## Mihomo 代理核心来源与安装

[Mihomo](https://github.com/MetaCubeX/mihomo) 由 **MetaCubeX 团队**开发维护，
使用 **GPL-3.0** 许可证。它负责实际的 HTTP/SOCKS 代理转发与节点连接，
管理器负责启动、配置和管理这个独立的第三方进程。

原生部署需要自行从 [官方 Releases](https://github.com/MetaCubeX/mihomo/releases)
下载对应操作系统和 CPU 架构的版本并解压。Linux/macOS 需赋予可执行权限，
然后通过 `agy-proxy configure --core /绝对路径/mihomo` 指定位置；
Windows 使用 `mihomo.exe`。仅编译管理器不会自动下载安装 Mihomo。

Docker 构建会自动从官方 `metacubex/mihomo:v1.19.33` 镜像复制代理核心，
无需另行安装。许可证与对应源码见 [第三方组件说明](THIRD_PARTY_NOTICES.md)。

## 启动

先构建前端，再构建 Go 程序（Go 1.25+、Node 22.12+）：

```sh
cd web
npm ci
npm run build
cd ..
go build -o agy-proxy ./cmd/agy-proxy
./agy-proxy configure --core /path/to/mihomo --agy /path/to/agy --model 有效模型ID
./agy-proxy --web
```

浏览器打开 `http://127.0.0.1:7910`，首次使用 `agy-proxy token` 显示的初始化令牌创建管理员账号和密码，以后使用账号和密码登录。服务器可使用 SSH 转发访问：

```sh
ssh -L 7910:127.0.0.1:7910 user@your-server
```

在界面导入自己的订阅。代码不包含个人订阅、节点密码或账户配置。Windows 使用 `.exe` 可执行文件及对应路径；macOS 使用其平台的 Mihomo。

## 常用命令

```sh
agy-proxy nodes --available       # 已通过 AGY 测试的节点，按延迟排序
agy-proxy probe --all --jobs 4    # 并发测延迟
agy-proxy test --all --jobs 4     # 并发真实请求，每个成功节点测试两次
agy-proxy best                    # 验证并选择可用节点
agy-proxy use 节点ID
agy-proxy run -- -p hi            # 自动带模型及本次子进程的代理环境
agy-proxy start
agy-proxy stop
agy-proxy install --scope system # Linux/Windows 管理员安装开机启动
```

测试使用独立 worker 代理端口，不切换正在使用的主代理。网络延迟低不等于 AGY 可用；地区、账户、模型权限仍需真实请求确认。测试并发默认为 4，最大 8；全部节点真实测试可能需要数分钟。

默认仅监听本机代理 `7900` 与 Web `7910`；不设置全局代理、不启用 TUN、不改防火墙及路由。其他服务只有主动连接代理端口才会走代理。节点与模型选择保存到 SQLite，启动服务后自动恢复；正在执行的任务在重启后记为中断，不自动重放。

## 导入与迁移

```sh
agy-proxy import --name 我的订阅 /path/to/config.yaml
agy-proxy import --name 我的订阅 https://example.com/subscription
# 目标管理器停止后执行：
agy-proxy import-clash --from /path/to/clash-verge-directory
agy-proxy migrate --from /path/to/old-python-data-directory
```

仅导入时读取 Clash 文件；运行不依赖 Clash Verge。AGY 自行安装并登录，必须配置有效模型 ID，避免 `plan model not specified`。

## 容器

```sh
docker compose up -d --build
docker compose exec agy-proxy agy-proxy token
```

镜像包含真正的 HTTP/SOCKS 转发核心，宿主机 AGY 可直接使用映射代理端口。Web 内真实 AGY 测试需要额外挂载 Linux 版 AGY 与认证数据。与本机服务同时使用时需调整宿主机端口，避免冲突。

### 宿主机全局使用 agy-proxy 命令

Docker 部署后，可以在宿主机任意目录直接执行 `agy-proxy`，无需每次输入
`docker exec`。需要额外安装一个全局包装脚本，Docker 不会自动安装它。

Linux/macOS：将以下内容保存为当前目录的 `agy-proxy` 文件：

```sh
#!/bin/sh
exec docker exec -i agy-proxy-manager agy-proxy "$@"
```

然后安装到 `PATH` 中的目录：

```sh
sudo install -m 755 ./agy-proxy /usr/local/bin/agy-proxy
agy-proxy status
agy-proxy nodes --available
agy-proxy use 节点ID
agy-proxy token
```

如果目标路径已有原生版本或包装脚本，先备份再替换。容器必须正在运行，
执行用户需要 Docker 权限。`agy-proxy-manager` 是本项目 Compose 定义的容器名，
修改容器名后需同步修改脚本。此入口不依赖当前目录，CLI 与 Web 共用容器数据。

Windows：将以下内容保存为 `agy-proxy.cmd`，放入 `PATH` 中的目录：

```bat
@echo off
docker exec -i agy-proxy-manager agy-proxy %*
exit /b %errorlevel%
```

`agy-proxy run` 和真实测试会在**容器内**执行 AGY，需要挂载 Linux 版 AGY
及登录配置。`import`、`configure` 等命令中的文件路径也属于容器内部，
宿主机文件需要先挂载。宿主机上的 AGY 可以单独使用 `127.0.0.1:7900` 代理。

`agy-proxy start/stop` 管理 Mihomo 代理进程；容器启停使用
`docker compose up -d` / `docker compose down`。管理员重置和离线迁移要求停止
Web 服务，需要使用相同数据卷的离线维护容器，不能通过运行中容器的全局入口执行。

详细说明见 [English README](docs/README.en.md)、[架构](docs/architecture.md) 和 [Docker 部署](docs/docker.md)。Windows/macOS 已支持交叉编译和平台 CI；本机未实际运行其原生开机服务。

### 管理员登录与密码恢复

管理员密码使用 bcrypt 哈希保存到 SQLite，至少 12 位、最多 72 字节。
初始化只允许执行一次，且必须提供本机初始化令牌，防止公网访客抢先注册。
登录与初始化接口每个客户端 IP 每分钟最多 8 次，全服务每分钟最多 60 次。
会话有效期为 8 小时，退出登录或重启服务会使会话失效。远程访问使用 HTTPS。

忘记密码时，先停止 Web 服务，再以相同数据目录执行 `agy-proxy admin-reset`，
重启服务后通过 `agy-proxy token` 获取新的初始化令牌，重新创建管理员。
这会重置管理员、轮换 CLI/初始化令牌，保留订阅、节点和代理设置。

### 宿主机多账号与多出口

在面板 **设置 → 多账号出口** 添加 `agy1:7901`、`agy2:7902`、`agy3:7903`，选择各自节点后应用。也可一键分配不同的已验证节点；节点不同不一定代表公网 IP 不同。出口只监听 `127.0.0.1`，未分配或节点被删除时拒绝连接。

```bash
./scripts/install-agy-profiles.sh --profiles agy1:7901,agy2:7902,agy3:7903
# 可选：仅把当前用户的现有 OAuth token 复制给 agy1（已有凭据不覆盖）
./scripts/install-agy-profiles.sh --seed-login agy1
agy-profiles status
agy1
agy2
agy3
```

安装脚本需要 Python 3，默认写入 `/var/lib/agy-profiles` 与 `/usr/local/bin`；普通用户可指定 `--root "$HOME/.local/share/agy-profiles" --bin-dir "$HOME/.local/bin"`。应以实际使用 CLI 的系统用户安装；不要为普通用户直接用 sudo 安装到 root 私有目录。新服务器先安装 AGY CLI 和代理管理器，再配置出口及执行脚本。

各 Profile 的 HOME、XDG 目录、认证、会话、daemon 状态相互独立，保留调用者 PATH、当前目录与系统权限。默认按需共享 `.ssh`、`.gitconfig`、`.docker`、Git/GitHub 配置，可用 `--no-links` 关闭。需要其他工具的用户级配置时自行配置或链接；这不是权限隔离或沙箱。脚本不修改原有 `agy` 登录及会话，只复制指定 Profile 的 token，不复制 PID/会话库；另外两个账号须分别首次登录。复制 token 不会创建新账号，`agy` 与 `agy1` 仍是同一个账号。

日常切换节点只调用对应策略组，无需重启 Mihomo。增删出口、改端口会重载配置；改名/改端口后需用相同参数重跑安装脚本。订阅更新、节点删除和全局设置仍沿用原有重启流程，不保证不断流。管理器二进制升级也需要一次服务重启。Profile 脚本不自动创建代理出口，也不会因删除面板出口而删除账户数据。

API（使用现有管理器认证）：`GET /api/slots`、`PUT /api/slots`（完整数组 `[{"name":"agy1","port":7901,"node":"订阅 / 节点名"}]`）、`POST /api/slots/assign`。验证工作进程不加载这些账号端口。

首页与侧栏 **AGY 账号** 提供每 5 秒刷新的账号状态：实时 Mihomo 策略组节点、已保存节点（不一致时额外显示）、本地端口监听、CLI 会话/remote-control 后台进程数量，以及凭据文件是否存在。后台更新器不计为在线会话。端口监听不代表外网连通，凭据存在不代表认证有效。Linux 本机通过 `/proc` 按独立 HOME 匹配 AGY 可执行文件；权限不足、非 Linux 或容器内无法可靠观察宿主机时显示未知。自定义 Profile 根目录需给管理器设置 `AGY_PROFILES_ROOT`。只检查凭据文件元信息，不读取或返回 token 内容。接口为 `GET /api/slots/status`，使用管理器认证。

节点列表的 **使用出口** 列分别标注默认端口和各账号绑定（如 `agy2 · 7902`），可按出口筛选，同一节点允许显示多个账号。账号绑定优先读取内核当前策略组，读取失败时只显示“已配置，状态未知”。绑定表示新连接的路由选择，不表示账号当前一定有流量。节点行内的“分配给出口…”可直接选择 agy1/agy2/agy3 或默认出口，选择后立即生效，无需预先设置全局目标；只更改所选出口，已使用该节点的出口标明“已使用”。同一节点可依次分配给多个出口，账号页也能管理。单账号切换接口为 `POST /api/slots/:name/select`，请求体为 `{"node":"订阅 / 节点名"}`。

### 在面板管理 AGY remote-control

打开 **AGY 账号 → 对应账号卡片 → 远程控制服务**。服务名称自动读取该 Profile 之前保存的名称；填入自定义名称后点击 **启动**，即可在 [Remote Control](https://antigravity.google.com) 按名称找到该实例。名称保存到各自 HOME 的 `.gemini/config/config.json` 中的 `userSettings.cliRemoteControlHostname`，其余插件、权限与用户设置保留。运行中修改名称，点击 **重启** 生效。

此功能目前需要管理器在 **Linux 宿主机以 root 运行，并有系统级 systemd**；其他环境会显示不可用原因。先分别完成 Profile 登录、分配有效节点并启动代理。面板使用当前安装的 AGY `remote-control serve` 入口，分别生成 `agy-remote-agy1.service`、`agy-remote-agy2.service`、`agy-remote-agy3.service`，使用各自 HOME/XDG 与 HTTP/HTTPS/SOCKS 代理端口。AGY 原生 `remote-control start --name ...` 在 Linux 使用同一个用户服务名，因此面板采用独立系统服务，避免三个账号覆盖彼此以及桌面服务退出时被一起清理。

**启动 / 重启**会启用该服务的开机启动，异常退出后自动重试。**停止**只停止对应远程后台服务并关闭其开机启动，保留登录凭据、名称、历史和其他交互会话。管理器或桌面重启不停止这些独立服务；服务器重启后会恢复已启用的服务。删除账号或修改 Profile 名称、端口前必须先停止其远程服务；日常换节点无需停止。页面每 5 秒更新本机服务状态，远程连接是否成功仍以 Remote Control 网站为准。

已有命令行启动的 daemon 会显示“由命令行运行”，先通过原启动方式停止，再交由面板管理。接管后使用面板按钮或对应 `systemctl` 命令管理；`agyN remote-control status/stop` 仍查询 AGY 原生用户服务，不能代表面板的独立系统服务。需要排查时使用 `systemctl status agy-remote-agy2.service` 与 `journalctl -u agy-remote-agy2.service -n 50`。

API 使用现有管理器认证及 Origin 检查：`POST /api/slots/:name/remote-control/start`、`restart`，请求体 `{"name":"我的服务名称"}`；`stop` 请求体 `{}`。结果以及 `GET /api/slots/status` 的 `remote_control` 字段返回名称、systemd unit、本机状态、管理归属、开机启动状态与不可用原因，不返回凭据或日志内容。启动请求失败会保留可检查的服务状态；配置加载失败会恢复原名称与配置。


“验证节点”支持多选账号，每个账号创建独立任务，使用其 HOME/XDG 目录内的登录凭据以及临时节点代理端口，HTTP/HTTPS/ALL_PROXY 均指向测试节点。没有凭据的账号不能提交。所填模型需对所选账号可用；节点页保留各账号最近的验证状态，任务记录保留账号、模型和完整请求结果。旧结果没有账号信息，显示为默认/历史记录。API `POST /api/jobs` 可传 `profile: "agy2"`；不传时使用管理器默认账号。账号测试结果不会被另一个账号的测试覆盖；常规“验证”不切换日常出口，“优选”任务则会切换其指定账号的出口。

### 查询各 Profile 的 token 用量

打开 **AGY 账号 → Token 用量 · 本机历史**。输入、输出、缓存读取/写入及推理计数分别展示，每分钟刷新，也可手动刷新。管理器认证接口为 `GET /api/slots/usage`。

统计只读打开各 Profile 的 `.gemini/antigravity-cli/conversations/*.db`，从 `gen_metadata.data` 中解析 `CortexStepGeneratorMetadata.chat_model → ChatModelMetadata.usage → ModelUsageStats`。这是当前本机 AGY 的内部 SQLite/Protobuf 格式，不是稳定的官方账单 API。不会同时累加 steps 中的镜像数据；有 provider/response/message ID 的记录按生成响应去重，无 ID 时每条生成记录统计一次。记录缺少计数或无法解析时会展示覆盖情况，不把读取失败标成零用量。不会返回提示词、对话正文、凭据或响应 ID。

此统计包含保留在本机的迁移历史及节点验证请求，不能代表账号所有设备的总用量或剩余额度。同一个 Profile 换登录账号后，旧记录仍在该 Profile 内，无法自动按真实账号拆分。删除会话会减少统计；内部格式变化可能导致部分记录无法统计。模型对输入与缓存 token 的包含关系不同，所以保留原始独立计数，不给出盲目相加的“总 tokens”，也不将推理计数再次加到输出。需要官方配额时应以 AGY/Antigravity 官方账号页面为准，本功能不推算额度百分比。

### magpie 多账号用量插件

迁移到独立 HOME 后，magpie 的原生采集器仍只读取它原先的 HOME。对应的 **AGY 多账号用量** 插件独立维护在本机 `magpie-plugins/packages/agy-profile-usage` 项目目录中，接入三个 Profile：

```bash
magpie plugin add /绝对路径/magpie-plugins/packages/agy-profile-usage
```

在 magpie 侧栏打开“AGY 多账号用量”，可查看同步状态、手动同步及暂停/恢复。采集代码直接运行在 magpie 插件宿主中，关闭插件即停止，不再依赖 systemd 同步任务。具体安装、配置及状态迁移见本机 `../magpie-plugins/packages/agy-profile-usage/README.md`。插件源码不放在本代理管理器仓库中。

请求通过 magpie 官方用量上报接口写入，以 agy1/agy2/agy3 为 Agent；在请求页选择“全部”或“上报”来源。三个账号的 HOME 保持独立，旧原生历史会排除，已上报记录沿用原请求 ID 去重。不会发送对话正文或凭据，也不伪造首字耗时及速度。费用仍由 magpie 根据模型估算。

旧 `scripts/sync-agy-magpie-usage.py` 和 systemd unit 仅保留作手动回退方案。本机已停用 `agy-magpie-usage.timer`，不要同时重新启用。插件直接接续原 `/var/lib/agy-magpie-usage/state.json`，无需重灌历史。

### 手动查询账号剩余额度

在 **账号 → 账号剩余额度** 点击对应 Profile 的“查询额度”。不定时查询，不自动消耗生成请求。也可使用：

```sh
agy-proxy quota --profile agy1
agy-proxy quota --profile agy2 --json
```

CLI 通过正在运行的管理器查询；API 为 `POST /api/slots/:name/quota`，沿用管理器认证。显示模型组剩余百分比或数量、重置时间、账号与套餐。未开启的重置窗口（1970 年时间）显示为“—”。

查询需要 Linux、Python 3、系统级 systemd，以及创建临时服务的权限（通常以 root 运行管理器）。AGY 路径应设置为原始程序而非 agyN 包装脚本；Profile 须已登录并有可用代理出口。每次启动独立临时服务，发送 `/usage` 并等待后续状态栏回调；单次查询超时返回错误，不回退到初始缓存。管理器一次只接受一个额度查询，重复请求会提示稍后重试。

状态栏接口没有后端刷新完成确认，因此返回 `freshness: "unconfirmed"`，页面明确显示“已请求刷新，后端实时性未确认”。`checked_at` 是读取时间，不代表后端数据更新时间。额度不变化也可以正常返回，不把数值变化作为刷新成功的证据。

临时服务使用独立 cgroup、自动清理的私有运行目录、35 秒运行上限及整个 cgroup 的停止清理；正常完成或取消时主动停止，管理器异常退出后由 systemd 的运行上限兜底。不会停止已有的 `agy-remote-*` 服务。临时启动 AGY 仍可能更新该 Profile 的正常缓存和日志。

额度查询成功后会将该 Profile 的最近一次结果写入 SQLite。页面重新打开时通过 `GET /api/slots/:name/quota` 读取已保存结果，不启动 AGY；未查询过返回 `null`。页面显示原查询时间，查询失败保留旧结果，读取旧结果不延长查询时间。Profile 的登录邮箱变化或凭据缺失时不展示旧账号结果。重置倒计时按绝对重置时间计算，不沿用保存时的倒计时。
