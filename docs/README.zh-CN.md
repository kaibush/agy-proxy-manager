# AGY Proxy Manager

独立的 AGY 代理管理器：Go 后端、React + TypeScript 前端、SQLite 持久化，单独管理 Mihomo。参考 New API 的分层架构，非其分叉。

支持导入订阅链接、Clash YAML、provider 配置和常见节点 URI；支持节点搜索、订阅筛选、延迟排序、切换节点、并发真实 AGY 测试、任务进度与取消。中文/英文、亮色/暗色和移动端界面均已提供。

节点页支持单个和批量删除，订阅页支持删除订阅及其节点，包括最后一个订阅；删空节点会停止代理。任务页支持删除单条已结束记录和清空所有已结束记录，保留节点测速、验证结果与进行中的任务。删除节点后，更新订阅或重新导入可能恢复这些节点。

## Mihomo 代理核心来源与安装

[Mihomo](https://github.com/MetaCubeX/mihomo) 由 **MetaCubeX 团队**开发维护，
使用 **GPL-3.0** 许可证。它负责实际的 HTTP/SOCKS 代理转发与节点连接，
管理器负责启动、配置和管理这个独立的第三方进程。

原生部署需要自行从 [官方 Releases](https://github.com/MetaCubeX/mihomo/releases)
下载对应操作系统和 CPU 架构的版本并解压。Linux/macOS 需赋予可执行权限，
然后通过 `agy-proxy configure --core /绝对路径/mihomo` 指定位置；
Windows 使用 `mihomo.exe`。仅编译管理器不会自动下载安装 Mihomo。

Docker 构建会自动从官方 `metacubex/mihomo:v1.19.33` 镜像复制代理核心，
无需另行安装。许可证与对应源码见 [第三方组件说明](../THIRD_PARTY_NOTICES.md)。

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

详细说明见 [英文 README](../README.md)、[架构](architecture.md) 和 [Docker 部署](docker.md)。Windows/macOS 已支持交叉编译和平台 CI；本机未实际运行其原生开机服务。

### 管理员登录与密码恢复

管理员密码使用 bcrypt 哈希保存到 SQLite，至少 12 位、最多 72 字节。
初始化只允许执行一次，且必须提供本机初始化令牌，防止公网访客抢先注册。
登录与初始化接口每个客户端 IP 每分钟最多 8 次，全服务每分钟最多 60 次。
会话有效期为 8 小时，退出登录或重启服务会使会话失效。远程访问使用 HTTPS。

忘记密码时，先停止 Web 服务，再以相同数据目录执行 `agy-proxy admin-reset`，
重启服务后通过 `agy-proxy token` 获取新的初始化令牌，重新创建管理员。
这会重置管理员、轮换 CLI/初始化令牌，保留订阅、节点和代理设置。
