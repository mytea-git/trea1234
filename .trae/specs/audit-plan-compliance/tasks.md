# Tasks

- [x] Task 1: 需求对照准备
  - [x] 从 `/.trae/documents/openclaw_admin_plan_v2.extracted.md` 抽取“完成标准/验收项”并补齐到本变更的 `checklist.md`
  - [x] 为每个验收项补充“代码证据（文件路径/关键实现点）”与“验证方法（命令/请求/预期）”

- [x] Task 2: 构建与运行冒烟（自动化）
  - [x] `npm install`
  - [x] `npm run build`
  - [x] 最小环境启动：`GATEWAY_TOKEN=... PORT=7860 node server/dist/index.js`
  - [x] API 冒烟：登录换 JWT、JWT/BASIC 访问 `/api/health`、访问 `/` 返回 200

- [x] Task 3: 关键能力验收（按计划书）
  - [x] 单端口聚合：对外仅 7860，静态资源由 server 托管
  - [x] 鉴权与安全：`/api/*` 仅允许 JWT 或 Basic，登录带速率限制，cookie 属性合理
  - [x] 反代：`/editor` 注入 tkn；`/terminal` 注入 Basic；`/openclaw` 注入 Bearer；三者 WS upgrade 分发存在
  - [x] R2：恢复失败不阻塞启动；live 同步；审计 logs/；快照与恢复策略（代码级+可选运行）
  - [x] HF Dataset：archive/list/rollback 接口存在且可选启用
  - [x] Agent：SSE 流式输出；补丁需要确认；readLog 限制；无人值守修复被健康监控调用
  - [x] 前端：ErrorBoundary + Suspense + route-level lazy；Agents 页面包含热力图 + 今日次数 + MD 新建/删除/防抖保存；Settings 含 provider CRUD + 操作按钮；Files/Console/Terminal iframe 页面可用

- [x] Task 4: 文档与证据
  - [x] README 包含 Secrets、FAQ、截图（来自实际运行页面）
  - [x] 将验收结果更新到 `checklist.md`（逐条勾选）
  - [x] 记录运行环境限制：当前环境无 docker CLI，Docker build/run 仅做静态检查（最终以 HF Spaces 构建为准）

# Task Dependencies

- Task 3 depends on Task 2
- Task 4 depends on Task 2
