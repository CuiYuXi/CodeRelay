# CodeRelay

[English](./README.md) | [简体中文](./README.zh-CN.md)

CodeRelay 是一个本地优先的桥接服务，用于先通过即时通讯渠道控制 Codex，并逐步扩展到移动端 Web 控制台。

它面向这样的工作流：Codex 持续运行在你自己的电脑上，而审批、线程切换、状态查看和远程提示词输入，则可以通过 Discord、Telegram、飞书等外部客户端完成。

## 项目状态

CodeRelay 目前仍处于开源项目早期阶段。

当前重点包括：

- 一套共享的 bridge core，用于管理 session、审批和事件流
- 基于 `codex app-server` 的 Codex 集成
- 通过 channel adapter 实现的 IM 控制能力

Web 控制台会在同一套运行时之上逐步扩展。

## 核心原则

- 本地优先执行：Codex 始终运行在你控制的机器上
- 清晰的适配器边界：一个 bridge core，对接多个 channel
- 默认安全：secrets 和运行时状态不进入仓库
- 面向线程的工作流：支持跨设备恢复和接力同一条会话线程

## 当前范围

当前仓库包含：

- 一套共享的 bridge runtime，用于处理 session、审批、事件发布和 workspace 绑定
- 一层围绕 `codex app-server` 构建的 Codex adapter
- Discord、Telegram、飞书的 channel adapter
- 一个负责组装 runtime 和 adapter 的 IM bridge server 应用

## 架构概览

```text
Telegram / Discord / Feishu / Web
              |
       Channel Adapters
              |
         Bridge Core
  - session registry
  - approval broker
  - event bus
  - workspace bindings
              |
        Codex Adapter
              |
      codex app-server
```

## 仓库结构

```text
apps/
  im-bridge-server/      # IM bridge 守护进程入口
packages/
  shared/                # 共享类型与契约
  bridge-core/           # Session、审批、事件总线
  codex-adapter/         # Codex 集成层
  channel-telegram/      # Telegram 适配器
  channel-discord/       # Discord 适配器
  channel-feishu/        # 飞书适配器
```

## 环境要求

- macOS 或 Windows，并已安装 Codex 桌面应用
- Node.js `20+`
- `npm`
- 一个用于测试的 Discord server
- 一个带 bot user 的 Discord application

## 快速开始

1. 克隆仓库并安装依赖。

```bash
git clone <your-repo-url>
cd CodeRelay
npm install
```

2. 创建本地环境配置文件。

```bash
cp apps/im-bridge-server/.env.example apps/im-bridge-server/.env.local
```

如果你在 Windows PowerShell 中操作，也可以使用：

```powershell
Copy-Item apps/im-bridge-server/.env.example apps/im-bridge-server/.env.local
```

3. 在 `apps/im-bridge-server/.env.local` 中填写必需配置。

4. 启动 bridge server。

```bash
npm run dev
```

5. 在 Discord 中执行以下命令完成测试：

- `/coderelay help`
- `/coderelay ask prompt:hello`
- 如果开启了 `DISCORD_MESSAGE_MODE`，也可以直接发送 `@CodexBot hello`
- `/coderelay-doctor`

## Discord 配置

### 创建 Discord application

在 Discord Developer Portal 中：

1. 创建一个新的 application
2. 打开 `Bot` 页面
3. 添加一个 bot user
4. 复制或重新生成 bot token
5. 如果你想使用普通消息 `@CodexBot ...` 或回复 bot 消息发 prompt，还需要开启 `MESSAGE CONTENT INTENT`

将该值写入：

```dotenv
DISCORD_BOT_TOKEN=your-bot-token
```

### 邀请 bot 进入服务器

将 bot 安装到你的 Discord server，并带上这些 scopes：

- `bot`
- `applications.commands`

推荐的 bot 权限：

- `View Channels`
- `Send Messages`
- `Use Slash Commands`
- `Read Message History`

### 获取服务器和频道 ID

先在 Discord 中开启 Developer Mode，然后：

- 右键服务器，复制 `Server ID`
- 右键测试频道，复制 `Channel ID`

将这些值写入：

```dotenv
DISCORD_GUILD_ID=your-server-id
DISCORD_ALLOWED_CHANNEL_IDS=your-channel-id
```

如果你想允许多个频道，可以使用逗号分隔：

```dotenv
DISCORD_ALLOWED_CHANNEL_IDS=channel-id-1,channel-id-2
```

## 配置方式

最快的配置方式是从这个模板开始：

```bash
cp apps/im-bridge-server/.env.example apps/im-bridge-server/.env.local
```

对于 Discord-first 的使用方式，最重要的配置项如下：

```dotenv
CODERELAY_BOT_NAME=CodeRelay
CODERELAY_PORT=4317
CODERELAY_CODEX_COMMAND=/Applications/Codex.app/Contents/Resources/codex
CODERELAY_DEFAULT_WORKSPACE=/absolute/path/to/your/workspace
CODERELAY_CODEX_MODE=app-server
CODERELAY_CODEX_APPROVAL_POLICY=on-request

TELEGRAM_ENABLED=false

DISCORD_ENABLED=true
DISCORD_BOT_TOKEN=your-bot-token
DISCORD_GUILD_ID=your-server-id
DISCORD_ALLOWED_CHANNEL_IDS=your-channel-id
DISCORD_MESSAGE_MODE=off
DISCORD_UI_LANGUAGE=zh-CN
```

在 Windows 上，建议至少把这两个配置改成当前机器的实际路径：

```dotenv
CODERELAY_CODEX_COMMAND=C:\Users\<你的用户名>\.codex\.sandbox-bin\codex.exe
CODERELAY_DEFAULT_WORKSPACE=C:\absolute\path\to\your\workspace
```

说明：

- `CODERELAY_DEFAULT_WORKSPACE` 必须是 Codex 要操作的工作目录的绝对路径
- 在 macOS 上，Codex 二进制路径通常是 `/Applications/Codex.app/Contents/Resources/codex`
- 在 Windows 上，建议优先把 `CODERELAY_CODEX_COMMAND` 指向 `%USERPROFILE%\.codex\.sandbox-bin\codex.exe`
- 如果 Windows 上的 `C:\Program Files\WindowsApps\...\codex.exe` 在启动 CodeRelay 时触发 `EPERM`、`Access is denied` 或类似 `spawn` 错误，不要继续用那个路径
- 对大多数本地单人使用场景来说，`CODERELAY_CODEX_APPROVAL_POLICY=on-request` 往往是在安全性和减少打断之间更平衡的选择
- `DISCORD_MESSAGE_MODE=off` 表示 Discord 只使用 slash commands
- `DISCORD_MESSAGE_MODE=mention` 表示只有显式 `@CodexBot` 才会把普通消息当作 prompt
- `DISCORD_MESSAGE_MODE=mention-or-reply` 还会允许你在允许频道里通过“回复 bot 消息”的方式继续发 prompt
- 如果你希望 Discord 命令描述和固定系统回复显示为英文，可将 `DISCORD_UI_LANGUAGE` 设置为 `en-US`
- 如果端口 `4317` 已被占用，可改成 `4318` 等其他端口

## 启动服务

使用以下命令启动 bridge：

```bash
npm run dev
```

正常启动时，日志中通常会包含这些信息：

- IM bridge server 已成功启动
- Discord channel 已启用
- Codex mode 为 `app-server`
- 如果本地存在持久化绑定，会显示已恢复的 session 绑定数量
- bot 登录成功
- slash commands 已注册到指定 guild

## 启动说明

- CodeRelay 现在会先绑定本地 HTTP 端口，再启动各个 channel adapter。如果配置端口已经被占用，进程会在第二个 Discord bot 实例开始处理交互之前就退出。
- Discord 登录和 slash command 注册现在会对 `ECONNRESET` 一类瞬时网络错误做少量自动重试。
- bridge runtime 现在会维护轻量的 session 进度元数据，便于后续客户端更稳定地展示最近的 agent 输出和等待审批状态。

## 故障排查

如果 Discord 里出现 `Unknown interaction` 或 `Interaction has already been acknowledged`，最常见的原因是同一个 bot 同时被多个本地 CodeRelay 进程连接了。

建议检查：

- 同一个 Discord bot 同时只保留一个本地 CodeRelay 实例
- 如果配置端口已经被占用，先停掉旧进程，再启动新进程
- 在 macOS 上，可以用 `lsof -nP -iTCP:4318 -sTCP:LISTEN` 查占用进程，再用 `kill <PID>` 停掉它

## 当前支持的 Discord 命令

- `/coderelay help`
- `/coderelay ask prompt:<text> [attachment]`
- `@CodexBot <text>`，当 `DISCORD_MESSAGE_MODE` 开启时可用
- `/coderelay continue`
- `/coderelay current`
- `/coderelay handoff`
- `/coderelay health`
- `/coderelay-doctor`
- `/coderelay approvals`
- `/coderelay approve [id]`
- `/coderelay deny [id]`
- `/coderelay progress`
- `/coderelay policy`
- `/coderelay set-policy policy:<mode>`
- `/coderelay projects [limit]`
- `/coderelay recent [limit]`
- `/coderelay threads [limit]`
- `/coderelay new [title]`
- `/coderelay rename title:<text>`
- `/coderelay resume id:<query>`
- `/coderelay hide id:<query>`
- `/coderelay archive id:<query>`
- `/coderelay unhide id:<query>`
- `/coderelay pin target:<query>`
- `/coderelay unpin target:<query>`
- `/coderelay use-project query:<name-or-path>`
- `/coderelay interrupt`

## 线程行为

CodeRelay 不会为每一条 Discord 消息都创建一个新线程。

当前行为是：

- 一个 Discord session 由 `channelId + userId` 唯一确定
- 连续执行 `/coderelay ask` 会持续使用当前绑定的线程
- 只有在以下情况才会创建或切换线程：
  - 这个 session 还从未和 Codex 对话过
  - 使用 `/coderelay new`
  - 使用 `/coderelay resume` 切换到另一条线程

当前 session 到 thread 的绑定会持久化到工作区下的 `.coderelay/session-bindings.json`，因此同一个 Discord session 在服务重启后仍然可以继续使用原来的线程。启动日志现在也会显示从这个文件中恢复了多少条 session 绑定。如果恢复出来的绑定指向了当前本地 Codex app-server 已经不存在的 thread，CodeRelay 现在会明确提示这个状态不一致，而不会静默创建替代线程。

你还可以通过 `/coderelay recent` 直接在 Discord 里查看当前线程最近的用户消息和 Codex 回复。

使用 `/coderelay health` 可以检查 Discord 频道、当前工作区、当前线程、消息模式、审批策略、待审批数，以及 Codex 线程列表是否可达。

使用 `/coderelay-doctor` 可以查看更深入的诊断信息，包括普通消息接入是否就绪、当前频道权限检查、Codex 可执行文件发现结果、app-server 连通性、默认工作区状态、bridge 侧审批降噪模式、当前 session 绑定状态、当前机器上的绑定可达性、恢复来源、最后恢复时间，以及最新一条待审批摘要。

使用 `/coderelay progress` 可以查看当前线程状态、当前 turn 开始时间、最近 bridge 事件、最新待审批摘要、最近用户消息、最近一次 agent 输出时间、最近一段 agent 输出，以及当前是否正在等待审批。

使用 `/coderelay resume id:<query>` 可以按列表序号、线程 ID 或前缀、标题关键字、workspace 关键字恢复线程。Discord 会在你输入 `id` 字段时提供 autocomplete 候选。

使用 `/coderelay hide id:<query>` 或 `/coderelay archive id:<query>` 可以把旧线程从 `/coderelay threads` 和 `/coderelay resume` 候选里隐藏。使用 `/coderelay unhide id:<query>` 可以重新显示隐藏线程。

使用 `/coderelay pin target:<query>` 可以置顶常用线程或项目。使用 `/coderelay unpin target:<query>` 可以取消置顶。线程和项目偏好会保存在本地 `.coderelay/thread-preferences.json`。

如果 `DISCORD_MESSAGE_MODE=mention`，CodeRelay 还会接受允许频道里的 `@CodexBot ...` 普通消息作为 prompt。如果 `DISCORD_MESSAGE_MODE=mention-or-reply`，你回复 bot 消息时也会触发 prompt。其他频道普通消息会继续被忽略。在这种普通消息模式下，Discord 附件会先下载到当前工作区下的 `.coderelay/inbox/...`，图片会作为本地图片输入转发，普通文件则会以本地文件路径的形式写入 prompt 文本。

中断后或长时间没有反馈时，可以使用 `/coderelay continue` 让 Codex 先汇报当前状态再继续当前线程。使用 `/coderelay rename title:<text>` 可以重命名当前线程，方便之后在线程列表和 resume 搜索里识别。

使用 `/coderelay approvals` 可以列出待审批请求。如果按钮消息不方便点击，可以用 `/coderelay approve [id]` 或 `/coderelay deny [id]`。当你省略 `id` 时，CodeRelay 会默认处理当前 Discord session 最新的一条待审批请求；如果提供 `id`，则可以使用审批列表序号或审批 ID 前缀。

当 `CODERELAY_CODEX_APPROVAL_POLICY=on-request` 时，bridge 现在会自动放行一小部分低风险只读操作，例如常见的 `rg`、`find`、`git status`、`git diff`、`npm test`，以及仅限本地读取的权限请求。更敏感的命令、文件写入、网络访问和更大范围的权限升级仍然会要求你审批。

最近线程进度现在会持久化到本地 `.coderelay/session-progress.json`，所以服务重启后，`/coderelay progress`、`/coderelay health` 和 `/coderelay continue` 能恢复更多上下文。如果本地还没有缓存进度，CodeRelay 会回退到最近线程历史，重建最近的用户/assistant 摘要。

较长的 Discord 回复现在会自动拆分成多条消息，而不是直接被截断，同时会尽量保证 fenced code block 在分段之后依然保持可读。

使用 `/coderelay projects` 可以列出最近线程里出现过的项目或工作区路径，使用 `/coderelay use-project` 可以把当前 Discord session 切换到另一个项目。切换项目时会清掉当前 session 的 thread 绑定，因此下一次 `/coderelay ask` 会从新选择的 workspace 开始。

使用 `/coderelay policy` 可以查看当前审批模式，使用 `/coderelay set-policy` 可以在运行时减少或增加审批提示。这个运行时切换会影响后续 turn，而 env 配置仍然是服务重启后的默认值。

## 安全说明

CodeRelay 设计为运行在本地机器上的服务，而不是共享的公共 relay。

仓库层面的规则：

- secrets 只放在本地 env 文件里
- 只提交示例配置
- 不要提交 token、日志、pairing state 或机器相关的运行时数据

## 许可证

MIT。详见 [LICENSE](./LICENSE)。
