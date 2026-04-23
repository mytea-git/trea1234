---
title: OpenClaw Admin
emoji: "\U0001F980"
colorFrom: indigo
colorTo: emerald
sdk: docker
app_port: 7860
---

# OpenClaw Admin（HF Spaces / Docker）

## 必填 Secrets

- `GATEWAY_TOKEN`

## 可选 Secrets

- `JWT_SECRET`（不填则容器每次启动随机生成，登录态会随重启失效）
- `OPENROUTER_API_KEY`（启用修复助手）
- `AGENT_MODEL`（默认 `anthropic/claude-sonnet-4`）
- `R2_ENDPOINT` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY` `R2_BUCKET_NAME`
- `HF_TOKEN` `HF_DATASET_REPO`

