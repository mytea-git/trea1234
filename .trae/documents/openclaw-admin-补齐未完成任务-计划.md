# OpenClaw Admin｜补齐未完成任务（实现计划）

## Summary

目标：基于 `openclaw_admin_plan_v2.docx` 的需求，补齐当前项目中尚未完成的条目，直到满足计划书的“完成标准/验收项”，并准备好可在 Hugging Face Spaces 免费 Docker 容器部署的一体化管理后台（对外仅 7860 端口）。

本计划假设：在进入执行阶段后，可以运行命令来从 docx 提取文本，并据此逐条对照实现；当前工作区仅发现 `openclaw_admin_plan_v2.docx`，未发现代码仓库文件。

## Current State Analysis

- 当前工作区文件：
  - `/workspace/openclaw_admin_plan_v2.docx`
- 未发现项目代码（无法直接在现有实现上“补齐缺口”）。
- 因 docx 为二进制格式，规划阶段无法在不运行命令的情况下读取其正文内容；需要在执行阶段先将 docx 提取为可检索文本，再据此生成逐条验收清单并落地实现。

## Proposed Changes

### 0) 从 docx 提取可读需求（执行阶段第一步）

- 目的：把计划书内容转成可 grep/引用的 markdown，以便：
  - 明确“未完成任务”列表（以计划书为准）
  - 逐条验证接口、页面、端口、鉴权、R2/HF Dataset、Agent、监控策略等要求是否满足
- 操作（执行阶段）：
  - 用脚本解压 docx（zip），读取 `word/document.xml` 并提取段落文本
  - 输出到：`/workspace/.trae/documents/openclaw_admin_plan_v2.extracted.md`
  - 基于 extracted.md 生成“验收 checklist”（同目录）

### 1) 生成项目骨架（若代码确实缺失）

如果执行阶段确认工作区没有现成代码，则按计划书技术栈创建一体化仓库：

- 目录结构（以计划书为准，若计划书指定不同结构，以 extracted.md 为准）：
  - `server/`：proxy-admin（Express）+ API + 子服务启动/监控 + R2/HF Dataset + Agent
  - `web/`：React SPA 管理后台（静态构建由 server 托管）
  - `Dockerfile` / `entrypoint.sh`：HF Spaces Docker 单端口部署
- 技术选型（若计划书未另行指定）：
  - Node 20
  - React 19 + Vite 6
  - Tailwind + shadcn/ui
  - JWT 登录态（登录用 GATEWAY_TOKEN 换 JWT，/api 只收 JWT；/editor /terminal /openclaw 也需 JWT 才可代理）

### 2) 补齐“前端错误边界与 Loading 状态”（完成标准）

- 目标：所有页面满足“Suspense + ErrorBoundary + Loading 状态”的统一体验。
- 改动（预期文件）：
  - `web/src/ui/App.tsx`：路由级懒加载（React.lazy）+ Suspense fallback
  - `web/src/ui/ErrorBoundary.tsx`：实现错误边界组件
  - `web/src/ui/Layout.tsx`：在内容区域包裹 ErrorBoundary，提供重试/回到首页按钮
  - `web/src/ui/pages/*`：将 iframe 页面（/files、/console、/terminal）做 route-level lazy import（满足性能优化条目）
- 行为：
  - API 401 自动跳转登录
  - 页面加载显示 skeleton/加载态
  - 运行异常显示错误页并提供重试

### 3) 健康监控四级修复（完成标准/附录约束）

以计划书为准实现“每 10 秒探测 + 四级修复”：

- L1：重启 OpenClaw（SIGTERM → wait → respawn）
- L2：触发 Agent 无人值守修复（skipConfirm 模式，有限步数、审计记录）
- L3：从 R2 拉取最近 healthy 快照覆盖配置后重启（带超时）
- L4：进入告警/保护态（例如仅展示错误并提示人工介入，或降级为只读）

改动（预期文件）：
- `server/src/healthMonitor.ts`：补齐分级逻辑与超时/次数策略
- `server/src/agent.ts`：增加无人值守模式参数（跳过确认、输出更结构化）
- `server/src/r2Sync.ts`：快照管理与恢复（如果计划书要求 JSON 快照，则改为 JSON；否则保持 tar.gz 并在文档说明）
- `server/src/index.ts`：健康状态 API 返回“当前级别/最近一次修复记录/最近错误原因”

### 4) R2 可靠性：恢复失败不阻塞启动（计划书约束）

- 目标：R2 恢复失败（网络/凭证错误）不应导致服务退出；应继续启动并在健康面板展示告警。
- 改动（预期文件）：
  - `server/src/index.ts`：R2 restore 包装 try/catch；将错误写入内存状态
  - `server/src/healthMonitor.ts` 或 `server/src/statusStore.ts`：增加 “R2 状态”字段用于 /api/health 展示

### 5) 审计日志写入 R2 logs/（计划书“安全与成本控制”）

- 目标：Agent 运行记录、健康修复记录、关键控制操作记录写入 R2 `logs/`（如计划书指定）。
- 改动（预期文件）：
  - `server/src/logger.ts`：统一日志接口（console + ring buffer + 可选 R2 写入）
  - `server/src/agent.ts`：记录每次工具调用摘要（不记录 secrets），写入 logs
  - `server/src/index.ts`：控制操作（update/restart/archive/rollback/sync）写审计日志

### 6) 性能优化（完成标准）

- 目标：满足“代码分割（lazy import iframe 页面）+ API 响应压缩”。
- 已做/待做：
  - 压缩：server 端启用 compression（若已实现则保持）
  - 代码分割：将 iframe 页面与 Monaco/热力图等重组件做路由级/组件级懒加载
  - 若 chunk 仍偏大：补充 Vite manualChunks（仅在确有必要时）

### 7) README 使用文档（完成标准）

- 目标：README 包含：
  - HF Secrets 配置说明（必填/可选）
  - 功能截图（至少：登录、设置、文件夹/终端/控制台、修复助手）
  - 常见问题：休眠、WS 代理、token、R2/HF Dataset 常见报错
- 文件：
  - `README.md`

### 8) 最终提交（按你的要求使用 git-commit）

执行阶段全部验收通过后：
- 用 conventional commits 方式提交（建议 scope：`admin` / `server` / `web` / `docker`）
- 必须确保不提交 secrets（不提交 .env、token、私钥等）

## Assumptions & Decisions

- 若执行阶段发现“项目代码并不缺失”，而是未同步到当前工作区：
  - 优先在现有代码上补齐差异，而不是重建项目结构。
- 以 extracted.md（docx 提取文本）作为最终需求来源；本计划中提到的文件路径/模块名若与计划书不一致，将以计划书为准进行调整。
- 认证方案：JWT 登录态 + 代理层对 /editor /terminal /openclaw 做鉴权与注入（你已确认该思路）。

## Verification Steps（执行阶段）

1) docx 提取后对照：列出“完成标准”每一条 → 对应到代码位置与测试方法
2) 本地构建：
   - `npm install`
   - `npm run build`
3) 本地启动（最小环境变量）：
   - `GATEWAY_TOKEN=... PORT=7860 node server/dist/index.js`
4) 冒烟测试（按计划书列出的端到端项）：
   - 登录 → Agents（热力图、MD 编辑保存）→ Settings（provider 测试、update/restart/sync/archive/rollback）→ Files（/editor WS 可用）→ Terminal（/terminal WS 可用）→ Console（/openclaw 可用）
   - 健康探测与自动修复流程：模拟 /healthz 失败，观察分级修复与记录
5) Docker 验证：
   - `docker build .`
   - `docker run -p 7860:7860 ...`（必要环境变量）
6) HF Spaces 验证（手动）：
   - Space build 成功、启动成功、无额外端口暴露、WS 功能正常

