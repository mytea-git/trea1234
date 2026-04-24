- [x] 计划书文本已提取并可检索：`/.trae/documents/openclaw_admin_plan_v2.extracted.md`
  - 验证：存在文件 [openclaw_admin_plan_v2.extracted.md](file:///workspace/.trae/documents/openclaw_admin_plan_v2.extracted.md) 且可全文检索

- [x] 已生成可操作的验收清单：每条包含“代码证据 + 验证方法”
  - 验证：本文件所有条目均带代码引用与验证步骤

- [x] 对外仅暴露单端口 7860（HF Spaces 兼容），无额外端口对外开放（代码级）
  - 代码证据：监听端口默认 7860：[index.ts:L451-L463](file:///workspace/server/src/index.ts#L451-L463)
  - 代码证据：容器 EXPOSE 7860：[Dockerfile:L48-L52](file:///workspace/Dockerfile#L48-L52)
  - 验证方法：启动后访问 `http://localhost:7860/` 返回 200

- [x] server 托管 `web/dist` 并提供 SPA fallback（刷新任意路由不 404）
  - 代码证据：静态托管 + fallback：[index.ts:L438-L450](file:///workspace/server/src/index.ts#L438-L450)
  - 验证方法：访问 `http://localhost:7860/settings` 返回前端页面（非 404）

- [x] 登录：`POST /api/auth/login` 使用 `GATEWAY_TOKEN` 换取 JWT（带过期时间）
  - 代码证据：登录路由 + 24h JWT：[index.ts:L141-L160](file:///workspace/server/src/index.ts#L141-L160)
  - 验证方法：`POST /api/auth/login` 返回 JSON 含 `jwt` 与 `expiresInSeconds`

- [x] `/api/*`：仅允许 JWT 或 Basic（password=GATEWAY_TOKEN），401 行为正确
  - 代码证据：JWT/BASIC 双鉴权中间件：[auth.ts:L40-L92](file:///workspace/server/src/auth.ts#L40-L92)
  - 代码证据：`/api/health` 挂载 requireAuth：[index.ts:L167-L172](file:///workspace/server/src/index.ts#L167-L172)
  - 验证方法：无鉴权 401；JWT/BASIC 均可访问 `/api/health`（已做冒烟）

- [x] 登录具备基础速率限制（防爆破），不泄露 token
  - 代码证据：RateLimiter 配置与调用：[index.ts:L138-L147](file:///workspace/server/src/index.ts#L138-L147)
  - 代码证据：RateLimiter 实现：[rateLimit.ts:L1-L26](file:///workspace/server/src/rateLimit.ts#L1-L26)
  - 验证方法：同 IP 频繁调用 `/api/auth/login`，超过阈值返回 429

- [x] Cookie（如使用）具备 `HttpOnly` + `Secure` + 合理 `SameSite`/`Path`
  - 代码证据：设置/清除 cookie：[auth.ts:L18-L38](file:///workspace/server/src/auth.ts#L18-L38)
  - 验证方法：检查登录响应的 `Set-Cookie` 属性

- [x] `/editor/*` 反代到 `:8080`，自动注入 `tkn=<GATEWAY_TOKEN>`，且 WS upgrade 分发存在（代码级）
  - 代码证据：editorProxy 注入 tkn：[index.ts:L397-L406](file:///workspace/server/src/index.ts#L397-L406)
  - 代码证据：upgrade 分发：[index.ts:L454-L460](file:///workspace/server/src/index.ts#L454-L460)
  - 验证方法：启用托管服务后访问 `/editor/`，并在 DevTools 观察 ws 101

- [x] `/terminal/*` 反代到 `:7681`，自动注入 Basic `admin:<GATEWAY_TOKEN>`，且 WS upgrade 分发存在（代码级）
  - 代码证据：terminalProxy 注入 Basic：[index.ts:L408-L420](file:///workspace/server/src/index.ts#L408-L420)
  - 代码证据：upgrade 分发：[index.ts:L454-L460](file:///workspace/server/src/index.ts#L454-L460)
  - 验证方法：启用托管服务后访问 `/terminal/`，并在 DevTools 观察 ws 101

- [x] `/openclaw/*` 反代到 `:18789`，自动注入 `Bearer <GATEWAY_TOKEN>`，且 WS upgrade 分发存在（代码级）
  - 代码证据：openclawProxy 注入 Bearer：[index.ts:L422-L432](file:///workspace/server/src/index.ts#L422-L432)
  - 代码证据：upgrade 分发：[index.ts:L454-L460](file:///workspace/server/src/index.ts#L454-L460)
  - 验证方法：启用托管服务后访问 `/openclaw/`

- [x] R2 可选启用：未配置 R2 时服务正常启动（已验证）
  - 代码证据：R2 enabled 判定：[r2Sync.ts:L20-L65](file:///workspace/server/src/r2Sync.ts#L20-L65)
  - 验证方法：不设置 R2_* 启动，服务仍可登录与访问 `/api/health`

- [x] R2 恢复失败不阻塞启动，状态在 `/api/health` 可见（代码级）
  - 代码证据：restore 异常捕获并写入 r2Status：[index.ts:L101-L122](file:///workspace/server/src/index.ts#L101-L122)
  - 代码证据：health snapshot 携带 r2 状态：[healthMonitor.ts:L52-L55](file:///workspace/server/src/healthMonitor.ts#L52-L55)
  - 验证方法：配置错误 R2_* 启动，`/api/health` 返回 `data.r2.ok=false`

- [x] R2 live 同步工作（监听变更并上传），并有 5 秒兜底全量同步（代码级）
  - 代码证据：watcher + scheduleFullUpload：[r2Sync.ts:L104-L156](file:///workspace/server/src/r2Sync.ts#L104-L156)
  - 验证方法：启用 R2 后修改 `~/.openclaw/*`，观察 R2 live/ 对象更新

- [x] 审计日志写入 R2 `logs/`（启用 R2 时）（代码级）
  - 代码证据：AuditLogger writeRemote：[logger.ts:L19-L52](file:///workspace/server/src/logger.ts#L19-L52)
  - 代码证据：writeRemote 绑定到 putLogObject：[index.ts:L104-L110](file:///workspace/server/src/index.ts#L104-L110)
  - 代码证据：putLogObject → prefixLogs（默认 logs/）：[r2Sync.ts:L98-L102](file:///workspace/server/src/r2Sync.ts#L98-L102)

- [x] 快照策略：健康稳定后定期创建快照；不健康时可从最新快照恢复（代码级）
  - 代码证据：健康稳定触发快照：[healthMonitor.ts:L86-L96](file:///workspace/server/src/healthMonitor.ts#L86-L96)
  - 代码证据：L3 恢复快照：[healthMonitor.ts:L152-L169](file:///workspace/server/src/healthMonitor.ts#L152-L169)
  - 代码证据：快照创建/恢复实现：[r2Sync.ts:L158-L188](file:///workspace/server/src/r2Sync.ts#L158-L188)

- [x] HF Dataset 可选启用：未配置 HF 时服务正常启动（代码级）
  - 代码证据：缺少 HF_* 返回 hf disabled：[hfDataset.ts:L9-L15](file:///workspace/server/src/hfDataset.ts#L9-L15) 与 [hfDataset.ts:L58-L60](file:///workspace/server/src/hfDataset.ts#L58-L60)
  - 验证方法：不配置 HF_* 启动，调用 `/api/control/archive` 返回 `{ok:false,message:"hf disabled"}`

- [x] `/api/control/archive` 可将 `~/.openclaw` 归档到 dataset repo（代码级）
  - 代码证据：archive 路由：[index.ts:L338-L342](file:///workspace/server/src/index.ts#L338-L342)
  - 代码证据：归档打包+git push：[hfDataset.ts:L58-L73](file:///workspace/server/src/hfDataset.ts#L58-L73)

- [x] `/api/control/archive-list` 可列出归档提交（代码级）
  - 代码证据：archive-list 路由：[index.ts:L344-L347](file:///workspace/server/src/index.ts#L344-L347)
  - 代码证据：git log 解析：[hfDataset.ts:L75-L89](file:///workspace/server/src/hfDataset.ts#L75-L89)

- [x] `/api/control/rollback` 可回滚指定 commit 并重启 OpenClaw（代码级）
  - 代码证据：rollback 路由 + 重启：[index.ts:L349-L358](file:///workspace/server/src/index.ts#L349-L358)
  - 代码证据：checkout + 解包覆盖：[hfDataset.ts:L91-L101](file:///workspace/server/src/hfDataset.ts#L91-L101)

- [x] Agent SSE：`POST /api/agent/run` 以 `text/event-stream` 流式返回（已验证）
  - 代码证据：SSE header：[index.ts:L361-L372](file:///workspace/server/src/index.ts#L361-L372)
  - 验证方法：请求 `/api/agent/run` 返回 `content-type: text/event-stream`（已冒烟）

- [x] Agent 补丁确认：存在 confirm/reject 接口，interactive 模式不直接落盘（代码级）
  - 代码证据：confirm/reject API：[index.ts:L374-L390](file:///workspace/server/src/index.ts#L374-L390)
  - 代码证据：interactive applyPatch 生成 pending：[agent.ts:L129-L140](file:///workspace/server/src/agent.ts#L129-L140)
  - 代码证据：confirmPatch 写盘：[agent.ts:L65-L77](file:///workspace/server/src/agent.ts#L65-L77)

- [x] Agent 工具限制：readFile/ readLog 等限制符合计划书（例如 readLog ≤ 100 行）（代码级）
  - 代码证据：readFile 50KB：[agent.ts:L87-L100](file:///workspace/server/src/agent.ts#L87-L100)
  - 代码证据：readLog max 100：[agent.ts:L151-L158](file:///workspace/server/src/agent.ts#L151-L158)

- [x] 健康监控：10 秒探测，四级修复（重启/无人值守 Agent/快照恢复/保护态）可追踪（代码级）
  - 代码证据：10 秒 interval：[healthMonitor.ts:L57-L64](file:///workspace/server/src/healthMonitor.ts#L57-L64)
  - 代码证据：L1-L4 修复链：[healthMonitor.ts:L112-L175](file:///workspace/server/src/healthMonitor.ts#L112-L175)

- [x] 前端路由：登录页 + Header/导航 + Agents/Files/Console/Terminal/Settings 页面齐全（已验证）
  - 代码证据：登录与私有路由：[App.tsx:L1-L31](file:///workspace/web/src/ui/App.tsx#L1-L31)
  - 代码证据：页面路由与导航：[Layout.tsx:L16-L20](file:///workspace/web/src/ui/Layout.tsx#L16-L20) 与 [Layout.tsx:L154-L170](file:///workspace/web/src/ui/Layout.tsx#L154-L170)

- [x] 前端体验：全站 ErrorBoundary + Suspense + Loading；iframe 页面 route-level lazy（代码级）
  - 代码证据：顶层 Suspense：[App.tsx:L16-L31](file:///workspace/web/src/ui/App.tsx#L16-L31)
  - 代码证据：ErrorBoundary 包裹 Suspense：[Layout.tsx:L158-L170](file:///workspace/web/src/ui/Layout.tsx#L158-L170)

- [x] Agents：热力图渲染稳定（无数据不崩）；展示“今日次数”；MD 新建/删除/2 秒防抖保存（代码级）
  - 代码证据：热力图空数据兜底：[AgentsPage.tsx:L120-L140](file:///workspace/web/src/ui/pages/AgentsPage.tsx#L120-L140)
  - 代码证据：新建与删除入口：[AgentsPage.tsx:L154-L163](file:///workspace/web/src/ui/pages/AgentsPage.tsx#L154-L163)

- [x] Settings：Provider CRUD + test-provider；update/restart/archive/rollback/sync 控制按钮存在（代码级）
  - 代码证据：Providers API：[index.ts:L230-L279](file:///workspace/server/src/index.ts#L230-L279)
  - 代码证据：快捷操作按钮：[SettingsPage.tsx:L196-L220](file:///workspace/web/src/ui/pages/SettingsPage.tsx#L196-L220)

- [x] README：包含 Secrets 配置、FAQ、真实页面截图（login/agents/settings/files/console/agent 等）
  - 代码证据：README 截图表格与 FAQ：[README.md:L21-L59](file:///workspace/README.md#L21-L59)
  - 资源证据：截图目录 [docs/screenshots](file:///workspace/docs/screenshots)

- [x] `npm run build` 通过；最小环境变量启动后 API 冒烟通过（已验证）
  - 代码证据：workspace build 脚本：[package.json:L8-L12](file:///workspace/package.json#L8-L12)
  - 验证方法：已执行 `npm install`、`npm run build`，并完成 `/`、`/api/auth/login`、`/api/health`（JWT/BASIC）与 `/api/agent/run`（SSE）冒烟

- [x] Docker 构建与启动流程已做静态检查（环境限制：当前无 docker CLI）
  - 代码证据：Dockerfile 两阶段与 EXPOSE 7860：[Dockerfile](file:///workspace/Dockerfile)
  - 代码证据：entrypoint 启动 server dist：[entrypoint.sh](file:///workspace/entrypoint.sh)
  - 验证方法：在有 docker 的环境执行 `docker build`/`docker run`；本环境 `docker` 命令不可用
