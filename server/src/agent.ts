import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { streamText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { z } from "zod";
import { applyPatch as applyUnifiedPatch } from "diff";
import { OPENCLAW_HOME, assertRelativePathWithin } from "./paths.js";
import { ProcessManager } from "./processManager.js";
import { R2Sync } from "./r2Sync.js";

function runCmd(cmd: string, args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout.on("data", (d) => out.push(Buffer.from(d)));
    p.stderr.on("data", (d) => err.push(Buffer.from(d)));
    p.on("exit", (code) => resolve({ code: code ?? 0, stdout: Buffer.concat(out).toString("utf-8"), stderr: Buffer.concat(err).toString("utf-8") }));
  });
}

export function createAgent(params: { pm: ProcessManager; r2: R2Sync }) {
  const openrouterApiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.AGENT_MODEL?.trim() || "anthropic/claude-sonnet-4";
  const provider = openrouterApiKey
    ? createOpenAI({
        apiKey: openrouterApiKey,
        baseURL: process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1",
        compatibility: "compatible",
        name: "openrouter"
      })
    : null;

  const tools = {
    readFile: tool({
      description: "Read a file under /root/.openclaw",
      parameters: z.object({ path: z.string().min(1) }),
      execute: async ({ path: rel }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
        const buf = await fs.readFile(abs);
        if (buf.byteLength > 50 * 1024) throw new Error("file too large");
        return buf.toString("utf-8");
      }
    }),
    listDir: tool({
      description: "List a directory under /root/.openclaw",
      parameters: z.object({ dir: z.string().min(1) }),
      execute: async ({ dir }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, dir);
        const entries = await fs.readdir(abs, { withFileTypes: true });
        const out = await Promise.all(
          entries.map(async (e) => {
            const p = path.join(abs, e.name);
            const st = await fs.stat(p);
            return { name: e.name, type: e.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtime.toISOString() };
          })
        );
        return out;
      }
    }),
    writeFile: tool({
      description: "Write a file under /root/.openclaw",
      parameters: z.object({ path: z.string().min(1), content: z.string() }),
      execute: async ({ path: rel, content }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, content, "utf-8");
        params.r2.scheduleFullUpload(OPENCLAW_HOME);
        return { ok: true };
      }
    }),
    applyPatch: tool({
      description: "Apply a unified diff patch to a file under /root/.openclaw",
      parameters: z.object({ path: z.string().min(1), patch: z.string().min(1) }),
      execute: async ({ path: rel, patch }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
        const before = await fs.readFile(abs, "utf-8");
        const after = applyUnifiedPatch(before, patch);
        if (after === false) throw new Error("patch failed");
        await fs.writeFile(abs, after, "utf-8");
        params.r2.scheduleFullUpload(OPENCLAW_HOME);
        return { ok: true };
      }
    }),
    readLog: tool({
      description: "Read recent openclaw logs",
      parameters: z.object({ lines: z.number().int().min(1).max(500).default(100) }),
      execute: async ({ lines }) => {
        const logs = params.pm.openclaw.status().recentLogs;
        return logs.slice(-lines).join("\n");
      }
    }),
    runDiagnostic: tool({
      description: "Run a diagnostic command from an allowlist",
      parameters: z.object({ command: z.string().min(1) }),
      execute: async ({ command }) => {
        const trimmed = command.trim();
        if (trimmed === "openclaw status --json") return runCmd("openclaw", ["status", "--json"]);
        if (trimmed === "curl -sS http://127.0.0.1:18789/healthz") return runCmd("curl", ["-sS", "http://127.0.0.1:18789/healthz"]);
        if (trimmed === "env | grep OPENCLAW") return runCmd("bash", ["-lc", "env | grep OPENCLAW"]);
        throw new Error("command not allowed");
      }
    }),
    restartOclaw: tool({
      description: "Restart openclaw process",
      parameters: z.object({}),
      execute: async () => {
        await params.pm.restartOpenclaw();
        return { ok: true };
      }
    }),
    syncToR2: tool({
      description: "Trigger full sync to R2",
      parameters: z.object({}),
      execute: async () => {
        const r = await params.r2.fullUpload(OPENCLAW_HOME);
        return r;
      }
    })
  };

  const system =
    process.env.AGENT_SYSTEM_PROMPT?.trim() ||
    [
      "你是一个专注于 OpenClaw AI Gateway 的维护 Agent。",
      "你的任务是：诊断 OpenClaw 配置和运行问题，并通过工具调用修复它们。",
      "操作规则：",
      "1. 修改文件前必须先用 readFile 读取当前内容，理解现有配置结构",
      "2. 优先使用 applyPatch（最小化修改），避免使用 writeFile 全量覆盖",
      "3. 操作范围严格限制在 /root/.openclaw 目录内",
      "4. 在可能造成中断的操作前（例如 restartOclaw）先解释原因，并确认风险",
      "5. 每次修复最后都要再次运行健康检查（curl -sS http://127.0.0.1:18789/healthz）确认结果"
    ].join("\n");

  async function runSse(params2: { message: string; res: any }) {
    if (!provider) {
      params2.res.write(`data: ${JSON.stringify({ type: "error", message: "OPENROUTER_API_KEY is missing" })}\n\n`);
      params2.res.end();
      return;
    }
    const ac = new AbortController();
    params2.res.on("close", () => ac.abort());

    const result = streamText({
      model: provider(model),
      system,
      messages: [{ role: "user", content: params2.message }],
      tools,
      maxSteps: 8,
      abortSignal: ac.signal
    });

    params2.res.write(`data: ${JSON.stringify({ type: "start" })}\n\n`);
    for await (const chunk of result.textStream) {
      params2.res.write(`data: ${JSON.stringify({ type: "text", text: chunk })}\n\n`);
    }
    params2.res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    params2.res.end();
  }

  return { runSse };
}
