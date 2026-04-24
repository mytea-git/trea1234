OpenClaw

后台管理系统

完整项目计划书  v2.0  —  详细设计版

部署目标：HuggingFace Spaces（Docker 免费层）

实时存储：Cloudflare R2（5 秒同步） + HF Dataset（大版本归档）

AI Agent：Vercel AI SDK + OpenRouter

编写日期：2026 年 4 月

第 1 章

项目概述

1.1 背景与目标

本项目为已在 HuggingFace Spaces 运行的 OpenClaw Gateway 构建一套完整的 Web 管理控制台。OpenClaw 是一个自托管的 AI Agent 网关，支持多渠道消息接入与多 AI 提供商路由。目前缺乏可视化管理界面，所有配置修改、版本更新、故障排查均需通过命令行操作，效率低且易出错。

本系统的核心目标是：

通过单一 Web 入口管理 OpenClaw 的全生命周期，无需 SSH 或命令行

提供类 VS Code 的文件编辑体验，支持在线修改配置和文档

内置 AI Agent，能够理解故障并自动修复 OpenClaw 配置文件

实现 5 秒级配置持久化（Cloudflare R2），防止容器重启导致状态丢失

将常用操作（更新版本、重启、回滚）封装为一键按钮

1.2 核心约束

约束项

处理策略

HF 免费层仅开放一个端口

所有子服务通过 :7860 → 内部端口的反向代理聚合

容器重启文件系统清空

所有持久化数据必须在启动时从 Cloudflare R2 恢复

2 vCPU / 16 GB RAM 上限

各子服务资源占用需严格控制，优先保障 OpenClaw 稳定性

HF Spaces 无 root 外部访问

Docker 容器内可 root，但不能开放额外端口到外部

免费层闲置可能休眠

admin server 需作为 keep-alive 心跳主进程保持容器存活

1.3 系统组件总览

组件

技术实现

职责

proxy-admin.js

Node.js / Express

管理服务主进程：反向代理 + REST API + 健康监控 + R2 同步 + 静态前端

React SPA 前端

React 19 + Vite 6

编译为静态文件，由 Express 托管，无独立进程

OpenVSCode Server

Gitpod 开源项目

完整浏览器版 VS Code，用于文件管理，内部 :8080

ttyd

C 语言轻量工具

Web 终端（bash），基于 xterm.js，内部 :7681

OpenClaw Gateway

npm 全局包

AI 核心进程，内部 :18789，被管理的目标服务

r2-sync 模块

Node.js 内嵌

Cloudflare R2 双向同步，chokidar 监听 + 5 秒调度

health-monitor 模块

Node.js 内嵌

每 10 秒健康探测，四级分级自动修复

AI Agent 模块

Vercel AI SDK

读文件→诊断→patch→重启的多步工具链，SSE 流式输出

第 2 章

前端界面详细设计

2.1 全局页面布局

页面采用上下两层固定布局结构：顶部固定页眉（height: 56px），下方内容区占满剩余视口高度。内容区根据当前路由渲染对应页面组件。

全局 CSS 骨架

html, body, #root { height: 100%; margin: 0; }

body { display: flex; flex-direction: column; background: #0f1117; color: #e6e6e6; }

.header  { height: 56px; flex-shrink: 0; position: sticky; top: 0; z-index: 100; }

.content { flex: 1; overflow: auto; }

/* iframe 页面：内容区撑满，iframe 100% 宽高 */

.iframe-page iframe { width: 100%; height: 100%; border: none; }

2.2 页眉组件（Header.jsx）

2.2.1 三区布局

区域

内容与交互

左侧区域（flex: 0）

AI 修复 Agent 入口按钮（图标 + 文字「修复助手」），点击后从左侧滑出 AgentSidebar

中央区域（flex: 1）

主导航菜单：智能体 | 文件夹 | 控制台 | 终端 | 设置（选中项高亮下划线）

右侧区域（flex: 0）

健康状态指示点（绿/黄/红）+ 个人头像按钮（32px 圆形）

2.2.2 健康状态指示点

绿色实心点：openclaw gateway 健康（/healthz 最近一次 200）

黄色闪烁点：检测中或正在修复中（动画 pulse）

红色闪烁点：连续失败 3 次，修复流程已触发，悬浮显示具体错误

点击指示点弹出健康详情浮层，显示各子服务状态和最近一次修复记录

2.2.3 个人头像下拉菜单

头像默认显示首字母缩写（无头像上传功能，纯展示）

下拉菜单项：「关于本系统」→ 显示版本信息 Modal；「退出登录」→ 清除 sessionStorage Token 并跳转登录页

2.3 智能体页面（AgentPage.jsx）

2.3.1 页面分区

区块

内容

上部 - 状态概览卡片

三列卡片：OpenClaw 运行状态（版本 + 在线时长）、今日聊天次数、最近修复记录（时间 + 结果）

中部 - 聊天时间热力图

react-activity-calendar 组件，展示 365 天聊天活跃度，支持悬浮查看日期和次数

下部 - MD 文档编辑器

左侧文件列表（~/.openclaw/workspace 下 .md 文件），右侧 Monaco 编辑区，2 秒防抖自动保存

2.3.2 热力图数据接口

后端 /api/stats/activity 接口：扫描 openclaw 会话日志文件，提取每条消息的时间戳，按天聚合后返回以下格式：

接口响应格式（GET /api/stats/activity）

// Response: 200 OK

{

"data": [

{ "date": "2026-01-01", "count": 12 },

{ "date": "2026-01-02", "count": 5  },

// ... 365 天

]

}

2.3.3 MD 文档编辑器规格

文件列表：GET /api/files/list?dir=workspace 返回 .md 文件名列表，左侧渲染为可点击列表项

文件加载：点击文件名后 GET /api/files/read?path=workspace/xxx.md 获取内容，加载到 Monaco

自动保存：Monaco onChange 事件触发 2 秒防抖，到时调用 POST /api/files/write 写回

保存状态：编辑器右上角显示「已保存 14:32」或「保存中...」或「保存失败（重试）」

新建文件：列表顶部「+ 新建」按钮，输入文件名（自动追加 .md），POST /api/files/write 写入空白内容

删除文件：文件名右侧悬浮删除图标，确认弹窗后 DELETE /api/files/delete

2.4 文件夹页面（FilesPage.jsx）

本页内容区为一个全屏 iframe，src 指向 /editor/?folder=/root/.openclaw。OpenVSCode Server 在此路径下提供完整 VS Code 体验。

配置项

说明

iframe 认证

URL 参数携带 ?tkn=<GATEWAY_TOKEN>，代理层验证后注入 connection-token cookie

默认工作目录

--default-folder /root/.openclaw，用户打开即看到 openclaw 目录

扩展限制

不联网安装扩展（HF 环境无 npm），只使用内置扩展（Markdown、JSON、YAML 高亮足够）

文件保存

VS Code 原生 Ctrl+S，直接写入容器内文件，R2 同步模块监听到变更后 5 秒内上传

终端集成

VS Code 内置终端可用，与 ttyd 页面等效，但文件管理时更方便在同一界面操作

2.5 控制台页面（ConsolePage.jsx）

内嵌 OpenClaw 原生 Control UI（/openclaw/），以 iframe 全屏显示。仅展示 openclaw 自带界面，不叠加任何我们自己的 UI 元素（页眉除外）。

注意  Control UI 默认要求 sessionStorage 中存有 gateway token。代理层在请求头注入 Authorization: Bearer <GATEWAY_TOKEN>，openclaw gateway 认证通过后控制台正常工作，无需用户手动粘贴 token。

2.6 终端页面（TerminalPage.jsx）

内嵌 ttyd 提供完整 bash 交互终端，iframe src 为 /terminal/。ttyd 以 Basic Auth 保护（用户名 admin，密码同 GATEWAY_TOKEN）。

配置项

说明

工作目录

ttyd 启动时指定 --cwd /root/.openclaw，默认 cd 到 openclaw 配置目录

Shell 环境

bash，PATH 包含 openclaw CLI（/usr/local/bin/openclaw）

中文支持

ttyd 内置 CJK 支持，无需额外配置

连接数限制

ttyd -m 2，最多 2 个并发 WebSocket 连接，防止资源滥用

只读模式

不启用（需要完整交互能力），但通过 Basic Auth 防止未授权访问

2.7 设置页面（SettingsPage.jsx）

2.7.1 AI API 提供商配置

分为「已配置提供商」表格和「添加新提供商」表单两个区域。

已配置提供商表格列：

提供商名称

Base URL

API Key

默认模型

操作

OpenRouter

https://openrouter.ai/api/v1

sk-or-...（隐藏）

claude-sonnet-4

编辑 | 删除 | 测试

（点击添加...）

—

—

—

添加/编辑表单字段：

提供商名称（必填，唯一标识，如 openrouter / anthropic / gemini）

Base URL（必填，OpenAI 兼容端点）

API Key（必填，密码框，显示/隐藏切换）

默认模型（选填，文本输入，支持自由填写）

「测试连接」按钮：调用 POST /api/config/test-provider，向该 endpoint 发送一条简单请求，返回延迟和可用性

注意  API Key 只存于 ~/.openclaw/openclaw.json（容器内），前端展示时后端返回 'sk-...****'（末尾 4 位可见），完整 Key 仅在 openclaw 进程运行时使用，不通过前端接口原文返回。

2.7.2 快捷操作按钮区

按钮

后端操作

前端反馈

更新 OpenClaw

调用 POST /api/control/update，执行 npm install -g openclaw@latest，更新完成后自动重启

实时日志流式输出（SSE）

重启 OpenClaw

调用 POST /api/control/restart，SIGTERM → 等待进程退出 → 重新 spawn

显示重启进度条（约 10-30 秒）

备份到 HF Dataset

调用 POST /api/control/archive，将 ~/.openclaw 打包推送到 HF Dataset 仓库

显示推送进度和 commit hash

从 HF Dataset 回滚

调用 GET /api/control/archive-list 获取版本列表，选择后 POST /api/control/rollback

版本选择下拉框 + 确认弹窗

查看当前版本信息

调用 GET /api/control/version，返回 openclaw 版本、Node.js 版本、系统信息

展示为信息卡片

强制同步到 R2

调用 POST /api/control/sync-r2，立即触发一次完整的 ~/.openclaw → R2 上传

显示同步文件数量和耗时

第 3 章

AI 修复 Agent 详细设计

3.1 Agent 定位与边界

AI Agent 是本系统的核心差异化功能，负责在以下两个场景中自动或交互式地修复 OpenClaw：

场景 A - 自动修复：健康监控检测到 openclaw 不健康时，在第二级修复阶段自动调用 Agent，分析日志和配置，执行 patch，尝试恢复服务。

场景 B - 手动修复：用户在页眉点击「修复助手」入口，打开 AgentSidebar，描述问题，Agent 交互式引导用户理解和确认每一步修复操作。

注意  Agent 的操作范围严格限制在 /root/.openclaw 目录内，禁止访问系统路径（/etc、/usr 等）。所有工具调用均记录审计日志。

3.2 技术框架

项目

说明

核心框架

Vercel AI SDK (ai@^4) — TypeScript 原生，支持 generateText / streamText + 多步工具调用

模型提供商

@openrouter/ai-sdk-provider — 官方支持，直接复用用户现有 OPENROUTER_API_KEY

默认模型

anthropic/claude-sonnet-4（可通过 AGENT_MODEL 环境变量覆盖）

参数验证

zod — 工具参数 Schema 定义和运行时校验

流式输出

streamText + SSE（Server-Sent Events）— 前端实时接收 Agent 思考过程

最大步数

maxSteps: 8 — 一次修复最多 8 轮工具调用，防止无限循环

3.3 工具（Tools）清单

工具名

功能

说明

readFile

读取单个文件内容

参数: path（限 /root/.openclaw 内）；返回: 文件文本内容

listDir

列出目录文件

参数: dir（限 /root/.openclaw 内）；返回: 文件名数组 + 大小 + 修改时间

writeFile

写入/覆盖文件

参数: path + content；写入完成后触发 R2 同步；返回: 成功/失败状态

applyPatch

结构化 diff 修改

参数: path + unified diff 格式的 patch 字符串；返回: patch 应用结果

readLog

读取 openclaw 日志

参数: lines（最近 N 行，默认 100）；从 journalctl 或日志文件读取

runDiagnostic

执行诊断命令

白名单命令：openclaw status --json / curl /healthz / env | grep OPENCLAW；返回: stdout

restartOclaw

重启 openclaw 进程

无参数；向 openclaw 进程发 SIGTERM，等待退出后重新 spawn；返回: 新 PID

syncToR2

同步配置到 R2

无参数；立即执行一次 R2 上传；返回: 上传文件数量

3.4 Agent 系统提示词（System Prompt）

agent/prompts.js - SYSTEM_PROMPT 摘要

你是一个专注于 OpenClaw AI Gateway 的维护 Agent。

你的任务是：诊断 OpenClaw 配置和运行问题，并通过工具调用修复它们。

操作规则：

1. 修改文件前必须先用 readFile 读取当前内容，理解现有配置结构

2. 优先使用 applyPatch（最小化修改），避免使用 writeFile 全量覆盖

3. 每次修改后必须用 runDiagnostic 验证修改是否生效

4. 重启 openclaw 前必须告知用户原因并等待确认（自动修复模式除外）

5. 禁止修改 /root/.openclaw 目录之外的任何文件

6. 禁止执行 rm -rf、shutdown、reboot 等危险命令

openclaw.json 关键字段说明：

providers[]     → AI 提供商配置（name/baseUrl/apiKey/models）

gateway.auth    → 认证配置（token/mode）

channels[]      → 消息渠道配置（telegram/discord/etc）

agents[]        → Agent 路由配置

3.5 Agent Sidebar 前端交互流程

用户点击页眉左侧「修复助手」按钮，AgentSidebar 从左侧以 300ms 动画滑入

显示 Agent 当前状态（空闲 / 运行中 / 上次运行时间）和最近一次修复摘要

用户在文本框输入问题描述（可选，留空则 Agent 自动扫描日志发现问题）

点击「开始诊断」，前端 POST /api/agent/run，建立 SSE 连接接收流式输出

Sidebar 实时显示 Agent 思考过程：工具调用名称、参数、返回结果（折叠显示）

Agent 产生文件修改时，前端弹出 diff 确认框，用户可「应用修改」或「放弃」

修复完成后显示摘要：修改了哪些文件、是否重启了 openclaw、健康状态变化

3.6 自动修复模式下的 Agent 调用

在健康监控触发第二级修复时，Agent 以无人值守模式运行（skipConfirm: true），跳过用户确认步骤，直接应用修改并重启。结果写入 R2 的 logs/ 目录，前端健康状态面板可查看。

自动修复调用示例（agent/index.js）

const result = await generateText({

model: openrouter.chat(process.env.AGENT_MODEL),

system: SYSTEM_PROMPT,

prompt: `自动修复模式：openclaw 连续 ${failCount} 次健康检查失败。`,

tools: { readFile, listDir, writeFile, applyPatch, readLog, runDiagnostic, restartOclaw },

maxSteps: 8,

});

// 将修复结果写入审计日志

await s3.putObject({ Key: `logs/auto-repair-${Date.now()}.json`, Body: JSON.stringify(result) });

第 4 章

健康监控与分级自动修复

4.1 监控指标

指标

检测方式

触发条件

openclaw /healthz

HTTP GET，期望 200

每 10 秒，3 次连续失败触发一级修复

openclaw /readyz

HTTP GET，期望 200

同上，用于区分「启动中」和「故障」

进程 PID 存活

kill -0 <pid>

每 10 秒，PID 消失立即触发一级修复

openclaw status --json

CLI 命令输出

每 60 秒，解析 deps 字段检查依赖健康度

内存占用

/proc/<pid>/status

每 60 秒，超过 4 GB 发出警告（不自动处理）

4.2 四级修复流程（state machine）

级别

名称

触发条件

操作

一级

快速重启

连续 3 次 /healthz 失败

SIGTERM → 等待 5s → spawn，超时 60s 进入二级

二级

AI 配置修复

一级重启后 60s 内仍不健康

调用 AI Agent（无人值守），修复配置后重启，超时 180s 进入三级

三级

R2 快照回滚

二级修复后 60s 内仍不健康

从 R2 拉取最近 [healthy] 快照覆盖配置，重启，超时 120s 进入四级

四级

人工告警

三级回滚后仍不健康

前端显示醒目红色告警横幅，保留所有日志，等待人工介入，停止自动修复

4.3 Healthy 快照机制

openclaw 连续 3 次 /healthz 通过（即处于稳定运行状态）时，自动将当前 ~/.openclaw 配置打包为 JSON，写入 R2 的 snapshots/ 目录

快照文件命名：snapshots/<ISO-timestamp>-healthy.json

R2 中最多保留 10 个 healthy 快照（FIFO，超出删除最旧的）

快照内容：openclaw.json 的完整内容 + 打包时间戳 + 当时版本号

快照不包含 workspace/ 下的用户文档（仅配置，避免快照体积过大）

4.4 前端健康状态 API（GET /api/health）

响应示例

{

"overall": "healthy",       // healthy | degraded | down | repairing

"openclaw": {

"alive": true,

"pid": 1234,

"uptime": 3600,            // 秒

"version": "1.8.2",

"healthz": 200,            // 最近一次状态码

"failCount": 0

},

"vscode": { "alive": true, "port": 8080 },

"ttyd":   { "alive": true, "port": 7681 },

"repair": {

"level": 0,                // 当前修复级别（0 = 无需修复）

"lastRepair": null,        // 最近一次修复时间

"lastResult": null         // success | failed

}

}

第 5 章

Cloudflare R2 存储详细方案

5.1 初始化与启动恢复流程

entrypoint.sh 启动时，调用 r2-sync.js restore 命令

r2-sync.js 列出 R2 的 live/ 前缀下所有文件（S3 ListObjects API）

逐个 GetObject 下载到 /root/.openclaw/ 对应路径，保持目录结构

如果 R2 为空（首次启动），跳过恢复，使用内置默认配置 providers.json 初始化

恢复完成后，entrypoint.sh 继续启动 openclaw gateway

注意  恢复过程中若 R2 连接失败（网络问题/凭证错误），不阻塞启动流程，继续使用容器内已有文件（或空目录），并在前端健康面板显示「R2 连接失败」警告。

5.2 实时同步机制（r2-sync.js）

采用「事件驱动 + 批量上传 + 防抖」的三层策略：

层一 - 事件驱动：chokidar.watch('/root/.openclaw') 监听文件变更（add/change/unlink 事件）

层二 - 防抖合并：变更事件进入待上传队列，5 秒防抖（最后一次事件后 5 秒执行上传），多次变更合并为一次 S3 操作

层三 - 批量上传：一次 S3 操作上传队列中所有文件，使用 Promise.all 并发（最多 5 个并发）

配置项

说明

上传时机

文件内容变更后 5 秒，或容器关闭前强制同步

删除同步

chokidar unlink 事件触发 S3 DeleteObject，保持 R2 和本地一致

跳过规则

跳过 .log 文件（会话日志过大）、node_modules/、.git/ 目录

错误重试

S3 操作失败后指数退避重试（1s, 2s, 4s），最多 3 次

关闭时同步

process.on('SIGTERM') 触发强制全量同步，确保最新状态写入 R2

5.3 R2 Bucket 完整目录结构

Bucket: <R2_BUCKET_NAME>

<bucket>/

├── live/                         # 实时同步镜像（对应 /root/.openclaw/）

│   ├── openclaw.json             # 主配置文件（providers、gateway、channels、agents）

│   ├── workspace/                # 工作区（含用户 .md 文档）

│   │   ├── HEARTBEAT.md

│   │   └── *.md

│   └── data/                     # openclaw 运行数据

│       └── credentials.json      # Dashboard 认证信息

├── snapshots/                    # Healthy 配置快照（最多保留 10 个）

│   ├── 2026-04-15T10:00:00Z-healthy.json

│   └── 2026-04-14T08:00:00Z-healthy.json

└── logs/                         # 修复审计日志（无限保留）

├── auto-repair-1713168000000.json

└── auto-repair-1713164400000.json

第 6 章

后端 REST API 完整规格

6.1 认证机制

所有 /api/* 接口均需认证。认证方式为 HTTP Basic Auth（用户名任意，密码为 GATEWAY_TOKEN）或 Bearer Token（前端登录后获取 JWT，有效期 24 小时）。

项目

说明

登录接口

POST /api/auth/login，Body: {password: string}，返回 {token: string}（JWT）

受保护接口

所有 /api/* 接口检查 Authorization: Bearer <token> 或 Basic Auth

iframe 认证

/editor/* 和 /terminal/* 通过代理层注入认证，不经过 JWT 流程

Token 刷新

前端检测到 401 时自动跳转登录页，不做 refresh token（简化实现）

6.2 文件管理接口（/api/files）

接口

参数

说明

GET /api/files/list

?dir=<相对路径>

返回目录下文件列表（含类型、大小、修改时间），限 /root/.openclaw 内

GET /api/files/read

?path=<相对路径>

返回文件文本内容，超过 1 MB 返回 413

POST /api/files/write

Body: {path, content}

写入文件内容，路径不存在时自动创建目录，触发 R2 同步

DELETE /api/files/delete

?path=<相对路径>

删除文件，触发 R2 同步（R2 侧也删除对应对象）

6.3 配置管理接口（/api/config）

接口

参数

说明

GET /api/config

—

返回 openclaw.json 全部内容（API Key 脱敏为末 4 位）

PUT /api/config/providers

Body: providers[]

覆盖写入 providers 字段，触发 openclaw reload

POST /api/config/test-provider

Body: {baseUrl, apiKey, model}

向该 endpoint 发一条测试请求，返回延迟和错误信息

6.4 控制接口（/api/control）

接口

参数

说明

POST /api/control/restart

—

SIGTERM openclaw → spawn，SSE 流式返回重启日志

POST /api/control/update

?version=latest

npm install -g openclaw@<version>，SSE 实时输出安装日志

GET /api/control/version

—

返回 {openclaw, node, npm, platform} 版本信息

POST /api/control/sync-r2

—

立即触发全量 R2 上传，返回 {files, bytes, duration}

POST /api/control/archive

—

将 ~/.openclaw 打包推送到 HF Dataset，返回 commit SHA

GET /api/control/archive-list

—

列出 HF Dataset 中历史归档版本（commit 列表）

POST /api/control/rollback

Body: {commit}

从 HF Dataset 指定 commit 恢复配置，重启 openclaw

6.5 Agent 接口（/api/agent）

接口

参数

说明

POST /api/agent/run

Body: {prompt?, autoMode?}

启动 Agent，返回 SSE 流（每个 token 一个 data 事件）

POST /api/agent/confirm-patch

Body: {patchId, apply}

用户确认/拒绝 Agent 提出的文件修改

GET /api/agent/history

—

返回最近 10 次 Agent 运行记录（含输入、输出、耗时）

6.6 统计接口（/api/stats）

接口

参数

说明

GET /api/stats/activity

?year=2026

返回 365 天聊天活跃度数据（从会话日志提取）

GET /api/health

—

返回全局健康状态（详见第 4 章）

第 7 章

Docker 与部署配置详细设计

7.1 Dockerfile（完整注释版）

Dockerfile

# ─── 阶段一：前端构建 ───

FROM node:22-alpine AS frontend-builder

WORKDIR /build/frontend

COPY frontend/package*.json ./

RUN npm ci --production=false

COPY frontend/ ./

RUN npm run build       # 输出到 /build/frontend/dist

# ─── 阶段二：后端依赖安装 ───

FROM node:22-alpine AS backend-builder

WORKDIR /build/admin

COPY admin-server/package*.json ./

RUN npm ci --production=true

# ─── 阶段三：运行时镜像 ───

FROM node:22-alpine AS runtime

# 安装系统工具

RUN apk add --no-cache bash curl ttyd git

# 安装 OpenClaw（全局 npm 包）

RUN npm install -g openclaw

# 安装 OpenVSCode Server

RUN curl -fsSL https://github.com/gitpod-io/openvscode-releases/releases/...

-o /tmp/openvscode.tar.gz && tar -xzf /tmp/openvscode.tar.gz -C /opt

# 复制构建产物

WORKDIR /app

COPY --from=frontend-builder /build/frontend/dist ./public

COPY --from=backend-builder  /build/admin/node_modules ./node_modules

COPY admin-server/ ./

# 复制启动脚本

COPY entrypoint.sh /entrypoint.sh

RUN chmod +x /entrypoint.sh

# HF Spaces 要求对外端口为 7860

EXPOSE 7860

ENTRYPOINT ["/entrypoint.sh"]

7.2 entrypoint.sh（完整启动序列）

entrypoint.sh

#!/bin/bash

set -e

echo '[1/6] Restoring config from Cloudflare R2...'

node /app/r2-sync.js restore || echo 'R2 restore failed, using defaults'

echo '[2/6] Starting OpenVSCode Server on :8080...'

node /opt/openvscode-server/out/server-main.js \

--port 8080 --host 127.0.0.1 \

--default-folder /root/.openclaw \

--connection-token "${GATEWAY_TOKEN}" \

--without-connection-token false &

VSCODE_PID=$!

echo '[3/6] Starting ttyd on :7681...'

ttyd -p 7681 -c "admin:${GATEWAY_TOKEN}" \

-m 2 --cwd /root/.openclaw bash &

TTYD_PID=$!

echo '[4/6] Ensuring openclaw is installed...'

openclaw --version || npm install -g openclaw

echo '[5/6] Starting openclaw gateway on :18789...'

openclaw start --port 18789 &

OPENCLAW_PID=$!

echo '[6/6] Starting admin server on :7860 (foreground)...'

exec node /app/server.js

7.3 server.js 路由层设计

server.js 路由分发逻辑

const express = require('express');

const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();

// 0. 认证中间件（/api/* 和 /editor/* 均需）

app.use('/api', authMiddleware);

// 1. 静态前端

app.use(express.static('/app/public'));

// 2. OpenVSCode Server（含 WebSocket）

app.use('/editor', createProxyMiddleware({

target: 'http://127.0.0.1:8080',

ws: true,   // WebSocket 代理（必须，VS Code 依赖 WS）

pathRewrite: { '^/editor': '' },

}));

// 3. ttyd（含 WebSocket）

app.use('/terminal', createProxyMiddleware({

target: 'http://127.0.0.1:7681',

ws: true,

}));

// 4. OpenClaw Gateway（含 WebSocket）

app.use('/openclaw', createProxyMiddleware({

target: 'http://127.0.0.1:18789',

ws: true,

pathRewrite: { '^/openclaw': '' },

}));

// 5. 管理 API 路由

app.use('/api/files',   require('./routes/files'));

app.use('/api/config',  require('./routes/config'));

app.use('/api/control', require('./routes/control'));

app.use('/api/agent',   require('./routes/agent'));

app.use('/api/stats',   require('./routes/stats'));

app.get('/api/health',  require('./routes/health'));

// 6. SPA 回退（所有未匹配路由返回 index.html）

app.get('*', (req, res) => res.sendFile('/app/public/index.html'));

const server = app.listen(7860);

server.on('upgrade', handleWebSocketUpgrade); // 代理层 WS 升级

第 8 章

完整项目文件结构

8.1 Space 仓库（HF Space Files）

space-repo/（推送到 HuggingFace Space 的文件）

space-repo/

├── Dockerfile

├── entrypoint.sh

├── README.md            # HF Space 配置头

│                        # sdk: docker

│                        # app_port: 7860

└── providers.json       # 默认 AI 提供商配置（首次启动写入）

8.2 管理服务（admin-server/）

admin-server/ 目录完整结构

admin-server/

├── server.js            # Express 主入口，路由分发 + WS 代理

├── package.json

├── r2-sync.js           # R2 双向同步模块（独立可执行 + 内嵌调用两用）

├── health-monitor.js    # 健康监控状态机 + 四级修复调度器

├── middleware/

│   ├── auth.js          # JWT + Basic Auth 认证中间件

│   └── rateLimit.js     # 防暴力破解限速（/api/auth 接口）

├── routes/

│   ├── auth.js          # POST /api/auth/login

│   ├── files.js         # /api/files/* 文件读写

│   ├── config.js        # /api/config 配置管理

│   ├── control.js       # /api/control/* 快捷操作（含 SSE 流）

│   ├── agent.js         # /api/agent/* AI Agent 接口（含 SSE 流）

│   ├── stats.js         # /api/stats/* 统计数据

│   └── health.js        # GET /api/health 健康状态

├── agent/

│   ├── index.js         # Vercel AI SDK Agent 主逻辑

│   ├── tools.js         # 8 个工具函数定义（含 zod Schema）

│   └── prompts.js       # 系统提示词 + 自动修复提示词

└── utils/

├── process.js       # spawn/kill openclaw 进程工具函数

└── logger.js        # 统一日志（写到 R2 logs/ 的封装）

8.3 前端（frontend/）

frontend/ 目录完整结构

frontend/

├── index.html

├── vite.config.js

├── tailwind.config.js

├── package.json

└── src/

├── main.jsx

├── App.jsx               # 路由 + Header + AgentSidebar

├── pages/

│   ├── LoginPage.jsx     # 登录页（密码框 + 提交）

│   ├── AgentPage.jsx     # 智能体页面

│   ├── FilesPage.jsx     # iframe OpenVSCode

│   ├── ConsolePage.jsx   # iframe OpenClaw UI

│   ├── TerminalPage.jsx  # iframe ttyd

│   └── SettingsPage.jsx  # 设置页

├── components/

│   ├── Header.jsx        # 顶部导航 + 健康指示点 + 头像

│   ├── AgentSidebar.jsx  # 左侧 AI 修复侧边栏

│   ├── HeatmapCard.jsx   # 热力图卡片组件

│   ├── MdEditor.jsx      # Monaco MD 编辑器 + 自动保存

│   ├── FileList.jsx      # MD 文件列表（左侧栏）

│   ├── StatusCard.jsx    # 状态概览卡片

│   ├── ApiConfigTable.jsx# AI 提供商配置表格

│   ├── ControlButtons.jsx# 快捷操作按钮组

│   ├── DiffViewer.jsx    # Agent 修改确认 diff 视图

│   └── HealthBadge.jsx   # 健康状态徽章（绿/黄/红）

├── hooks/

│   ├── useHealth.js      # @tanstack/react-query 轮询健康接口

│   ├── useAutoSave.js    # 2 秒防抖自动保存 hook

│   └── useSSE.js         # SSE 流接收 hook（update/agent）

└── store/

├── authStore.js      # zustand: token + 登录状态

├── healthStore.js    # zustand: 全局健康状态缓存

└── agentStore.js     # zustand: Agent 运行状态 + 历史

第 9 章

完整环境变量与 HF Secrets 配置

9.1 HF Space Secrets 完整列表

变量名

是否必填

说明

GATEWAY_TOKEN

必填

OpenClaw 认证 Token；同时用于 admin 界面登录密码、ttyd Basic Auth、OpenVSCode connection-token

HF_TOKEN

必填

HuggingFace API Token（write 权限），用于推送 HF Dataset 大版本归档

HF_DATASET_REPO

必填

HF Dataset 仓库名，格式：<用户名>/<仓库名>，如 psdhup/openclaw

OPENROUTER_API_KEY

必填

OpenRouter API Key，AI Agent 和 openclaw providers 使用

OPENROUTER_BASE_URL

可选

默认 https://openrouter.ai/api/v1，自定义部署时使用

R2_ACCESS_KEY_ID

必填

Cloudflare R2 API 访问密钥 ID

R2_SECRET_ACCESS_KEY

必填

Cloudflare R2 API 访问密钥

R2_BUCKET_NAME

必填

R2 存储桶名称（需提前在 Cloudflare 控制台创建）

R2_ENDPOINT

必填

R2 S3 兼容端点，格式：https://<accountid>.r2.cloudflarestorage.com

R2_SYNC_INTERVAL_MS

可选

R2 同步防抖间隔，默认 5000（5 秒），最小建议 3000

AGENT_MODEL

可选

AI Agent 使用的模型，默认 anthropic/claude-sonnet-4

JWT_SECRET

可选

JWT 签名密钥，不填则自动生成（容器重启后登录状态失效）

VSCODE_EXTENSIONS

可选

逗号分隔的扩展 ID 列表，启动时自动安装（需网络访问）

第 10 章

开发里程碑与任务拆解

阶段一：骨架搭建（预计 3-5 天）

任务

完成标准

搭建 admin-server Express 骨架

server.js + 路由目录 + auth 中间件，跑通 :7860 入口

搭建 React + Vite + Tailwind 前端

项目初始化 + shadcn/ui 配置 + 路由框架 + Header 骨架

实现 OpenVSCode Server Docker 安装

Dockerfile 中下载安装 + /editor/ 代理路由

实现 ttyd Docker 安装

Dockerfile 中安装 ttyd + /terminal/ 代理路由

实现 OpenClaw Gateway 代理

/openclaw/ 代理路由 + WS 支持

完成 Dockerfile 多阶段构建

能够在 HF Spaces 成功构建并启动

阶段二：核心功能（预计 5-7 天）

任务

完成标准

Cloudflare R2 同步模块（r2-sync.js）

启动恢复 + chokidar 监听 + 5 秒批量上传 + SIGTERM 强制同步

健康监控模块（health-monitor.js）

10 秒轮询 + 状态机 + 一级和三级修复（重启和 R2 回滚）

GET /api/health 接口

返回全局健康 JSON，前端健康指示点联调

智能体页面：热力图

/api/stats/activity 接口 + react-activity-calendar 渲染

智能体页面：MD 编辑器

/api/files/* 接口 + Monaco + useAutoSave hook 联调

设置页面：AI API 配置表格

GET/PUT /api/config/providers + 测试连接 + 表单 UI

设置页面：快捷操作按钮

/api/control/restart + /api/control/update（SSE 日志流）

登录页面

POST /api/auth/login + JWT 存储 + PrivateRoute 保护

阶段三：AI Agent 集成（预计 4-6 天）

任务

完成标准

搭建 Vercel AI SDK + OpenRouter

agent/index.js 可调用，8 个工具全部联调通过

实现 /api/agent/run SSE 接口

streamText 结果通过 SSE 流到前端，工具调用可见

实现 AgentSidebar 前端组件

输入框 + SSE 实时显示 + DiffViewer 确认流程

集成二级自动修复

health-monitor.js 在二级修复阶段调用 agent/index.js

实现 Healthy 快照写入

openclaw 稳定后自动写快照到 R2 snapshots/ 目录

审计日志写入

Agent 每次运行结果写入 R2 logs/ 目录

阶段四：完善与收尾（预计 2-3 天）

任务

完成标准

实现 HF Dataset 归档和回滚

/api/control/archive + /api/control/rollback 接口联调

设置页面：回滚功能

版本列表下拉 + 回滚确认弹窗 + 进度反馈

前端错误边界和 Loading 状态

所有页面添加 Suspense + ErrorBoundary

完整部署到 HF Spaces 测试

端到端冒烟测试：热力图、文件编辑、终端、Agent 修复

性能优化

代码分割（lazy import iframe 页面）+ API 响应压缩

编写 README 使用文档

环境变量配置说明 + 功能截图 + 常见问题

第 附 章

附录：关键技术注意事项

A. WebSocket 代理注意事项

http-proxy-middleware 在 Express 中需要同时处理 HTTP 和 WS Upgrade 请求

WS 代理需要在 app.listen() 返回的 server 对象上监听 upgrade 事件，不能只依赖 Express 中间件

OpenVSCode Server 使用 WebSocket 进行文件变更通知和终端通信，WS 代理失败会导致编辑器无响应

ttyd 核心功能完全依赖 WebSocket，HTTP 代理不够，必须同时支持 WS

server.on('upgrade', (req, socket, head) => { proxy.upgrade(req, socket, head); });

B. OpenVSCode Server 认证方案

--connection-token 参数设置后，所有请求必须携带 ?tkn=<token> 或对应的 cookie

代理层在转发 /editor/ 请求时，在 URL 中追加 tkn 参数：pathRewrite 结合 router 函数实现

或者使用 --connection-token-file 读取文件中的 token，避免命令行泄露

C. HF Spaces 的隐藏限制

免费层 Space 在无访问 30 分钟后会休眠，proxy-admin.js 作为前台进程可避免这一问题（只要 Space 被访问过）

Docker 容器内时区默认 UTC，日志和快照时间戳建议统一使用 ISO 8601 格式

HF Spaces 环境变量（Secrets）在容器启动时注入，不支持运行时动态更新（修改 Secret 需重启 Space）

容器内网络访问受限，outbound 请求（调用 OpenRouter、R2、HF API）正常，inbound 只有 7860

D. Cloudflare R2 成本控制

项目

说明

每月写操作数估算

5 秒同步 × 平均每次 3 个文件 = 约 51840 次/月，远低于免费额度 100 万次

每月读操作数估算

启动时一次性读取（约 50 次），plus 快照和日志读取，可忽略不计

存储量估算

openclaw.json（<10 KB）+ workspace/*.md（<1 MB）+ 快照（10 个 × <50 KB）≈ 2 MB

日志归档

每次 Agent 运行约 10-50 KB 日志，建议设置 30 天自动过期删除（R2 生命周期规则）

E. AI Agent 安全与成本控制

maxSteps: 8 限制单次修复最多 8 轮工具调用，防止 token 超支

readLog 工具限制最多返回 100 行，readFile 限制最多 50 KB，防止上下文过大

自动修复模式每次触发前检查：距上次 AI 修复至少 5 分钟，防止频繁触发消耗 API 配额

所有 Agent 运行记录写入 R2 审计日志，包含 token 使用量，便于成本追踪

— 计划书结束（v2.0）—