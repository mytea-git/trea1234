---
title: OpenClaw Admin
emoji: "🦀"
colorFrom: indigo
colorTo: emerald
sdk: docker
app_port: 7860
---

# OpenClaw Admin（HF Spaces / Docker）

一个可在 Hugging Face Spaces 免费 Docker 容器部署的一体化 OpenClaw 管理后台：

- 对外仅暴露 `:7860`
- 内部启动并反向代理：
  - OpenVSCode Server（`:8080` → `/editor/*`，含 WS）
  - ttyd（`:7681` → `/terminal/*`，含 WS）
  - OpenClaw Gateway（`:18789` → `/openclaw/*`）
- 管理 API：`/api/*`（JWT 或 Basic）

## 必填 Secrets

- `GATEWAY_TOKEN`：管理员 token

## 可选 Secrets

- `JWT_SECRET`：不填则每次启动随机生成（登录态会随重启失效）
- `OPENROUTER_API_KEY`：启用修复助手
- `AGENT_MODEL`：默认 `anthropic/claude-sonnet-4`
- R2（持久化 + 审计日志 + 快照）：
  - `R2_ENDPOINT` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY` `R2_BUCKET_NAME`
  - 可选：`R2_PREFIX_LIVE` `R2_PREFIX_LOGS` `R2_PREFIX_SNAPSHOTS`
- HF Dataset（归档/回滚）：
  - `HF_TOKEN` `HF_DATASET_REPO`

## 截图

| 登录 | 智能体 | 设置 |
| --- | --- | --- |
| ![login](docs/screenshots/login.png) | ![agents](docs/screenshots/agents.png) | ![settings](docs/screenshots/settings.png) |

| 文件夹 | 控制台 | 修复助手 |
| --- | --- | --- |
| ![files](docs/screenshots/files.png) | ![console](docs/screenshots/console.png) | ![agent](docs/screenshots/agent.png) |

## FAQ

### 1) 为什么需要 7860 单端口？

HF Spaces（Docker SDK）只允许暴露一个端口。本项目用 proxy-admin 统一转发 `/editor`、`/terminal`、`/openclaw` 与 `/api`。

### 2) /api 为什么同时支持 JWT 和 Basic？

- 前端交互使用 JWT（登录用 GATEWAY_TOKEN 换 JWT）
- 脚本/外部调用可直接用 Basic（password=GATEWAY_TOKEN）

### 3) WebSocket 代理是否支持？

支持。OpenVSCode 与 ttyd 都依赖 WebSocket，本项目在 `server.on("upgrade")` 里做了分发。
