# AGY 多账号用量：magpie 插件

在 magpie 插件宿主内直接采集本机 AGY Profiles 的已完成调用，用 magpie 官方 `POST /v1/magpie/usage/requests` 接口写入用量。没有 Python 子进程、独立 daemon 或 systemd 定时器。

## 安装与使用

```bash
magpie plugin add /绝对路径/agy-proxy-manager/plugins/magpie-agy-usage
```

在 magpie 侧栏的插件区域打开 **AGY 多账号用量**。页面提供各账号记录数、待同步数、最后成功时间、错误提示、立即同步和暂停/恢复。请求明细仍在 magpie 的用量页面，Agent 为 `agy1/agy2/agy3`，来源为上报。

插件选项：

```bash
magpie plugin options /绝对路径/agy-proxy-manager/plugins/magpie-agy-usage '{"profilesRoot":"/var/lib/agy-profiles","legacyHome":"/root","stateFile":"/var/lib/agy-magpie-usage/state.json","gatewayURL":"http://127.0.0.1:3425","intervalSeconds":30}'
```

`legacyHome` 必须是 magpie 原来扫描的 HOME，其 brain 目录不可读时停止上报，避免误灌历史。`gatewayURL` 只允许本机 HTTP 地址，同步不会使用全局网络代理。页面服务只监听 `127.0.0.1:17912`，远程浏览器通过 magpie 自带的插件页面代理访问。后台宿主未启动时打开插件页面即可启动；启动后即使切到其他页面仍会定时采集。插件宿主退出时采集随之停止。

关闭或卸载在 magpie 的插件管理中进行，也可以：

```bash
magpie plugin off /绝对路径/agy-proxy-manager/plugins/magpie-agy-usage
magpie plugin rm /绝对路径/agy-proxy-manager/plugins/magpie-agy-usage
```

关闭后不会有独立采集进程留下，已有用量不删除。页面“暂停”单独持久化，重启后仍暂停，点击恢复即可继续。

## 从旧同步脚本迁移

沿用 `/var/lib/agy-magpie-usage/state.json` 和相同请求 ID 算法，因此旧脚本已经上报的记录不会重复导入。确认插件的最后成功时间更新后，停用旧任务：

```bash
systemctl disable --now agy-magpie-usage.timer
systemctl stop agy-magpie-usage.service
```

## 数据范围与去重

只发送完成请求的时间、模型、token 计数和会话标识；不发送正文、思考文本或凭据。按会话 ID + 步骤排除旧 HOME 中 magpie 原生采集器能看到的历史。每个新请求的 ID 由 Profile + 会话 + 步骤生成，与旧 Python 桥接一致。服务端也会去重，即使网络响应丢失后重试也不会重复累计。

不伪造耗时、错误请求或实际扣费；费用由 magpie 自己估算。统计依赖 AGY 的本机 transcript 格式，缺少完成状态或 token 计数的记录不导入。同一 Profile 更换登录账号不会自动拆分旧记录。

## 验证

`node --test plugins/magpie-agy-usage/test.mjs` 验证跨账号采集、旧历史去重、与 Python 相同的请求 ID、状态迁移、串行执行、网络失败重试、暂停持久化及无效状态保护。已在本机 magpie 的真实插件页验证账号计数、暂停/恢复以及禁用后服务停止。纯 Node HTTP 上报不修改供应商路由和账号代理。
