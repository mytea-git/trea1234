# OpenClaw Admin｜计划书对照验收 Spec

## Why

当前项目以 `openclaw_admin_plan_v2.docx` 作为计划书来源，需要一个可重复执行、可追溯到代码位置的验收流程，确认实现是否满足计划书要求，并将差异变成可执行的修复任务。

## What Changes

- 建立“计划书 → 验收项 → 代码证据 → 验证方法”的对照矩阵（体现在 `checklist.md`）
- 将验收项转成可执行的验证步骤（体现在 `tasks.md`），避免人工口头检查
- 产出可复用的验收口径：对外仅 7860、API 鉴权、三路反代含 WS、R2/HF Dataset、Agent SSE、前端体验（ErrorBoundary/Suspense/lazy）等

## Impact

- Affected specs: 部署、鉴权、反向代理、持久化（R2）、归档/回滚（HF Dataset）、Agent、前端 UX、可观测性/自愈
- Affected code: `server/src/*`、`web/src/*`、`Dockerfile`、`README.md`

## ADDED Requirements

### Requirement: 可重复的验收流程

系统验收流程 SHALL 满足：

- 以计划书提取文本为来源：`/.trae/documents/openclaw_admin_plan_v2.extracted.md`
- 每条验收项必须同时具备：
  - 代码证据（文件路径 + 行号范围或关键函数/路由）
  - 验证方法（可自动化的命令或可复现的 UI 步骤）
- 验收通过后，`checklist.md` 中对应条目 MUST 打勾（`- [x]`）

#### Scenario: 成功验收

- **WHEN** 执行 `tasks.md` 中规定的构建/启动/冒烟步骤
- **THEN** `/api/auth/login`、`/api/health`、静态页面、关键反代路径、核心控制接口全部可用
- **AND** `checklist.md` 所有条目均已打勾

## MODIFIED Requirements

### Requirement: 计划书差异管理

当验收发现与计划书不一致时：

- MUST 在 `tasks.md` 增加修复任务（不在验收文档里直接“口头备注”）
- 修复完成后 MUST 重新执行相关验证步骤并更新 `checklist.md`

## REMOVED Requirements

无

