import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { generateText, streamText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { z } from "zod";
import { applyPatch as applyUnifiedPatch } from "diff";
import { OPENCLAW_HOME, assertRelativePathWithin } from "./paths.js";
import { ProcessManager } from "./processManager.js";
import { R2Sync } from "./r2Sync.js";
import { AuditLogger } from "./logger.js";

type PendingPatch = { id: string; path: string; patch: string; summary?: string; createdAt: string };
type AgentHistoryItem = { id: string; at: string; mode: "interactive" | "unattended"; message: string; pendingPatchIds: string[]; ok: boolean };

function nowIso() {
  return new Date().toISOString();
}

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

export class AgentService {
  private pm: ProcessManager;
  private r2: R2Sync;
  private audit: AuditLogger;
  private provider: ReturnType<typeof createOpenAI> | null;
  private model: string;
  private pending = new Map<string, PendingPatch>();
  private history: AgentHistoryItem[] = [];

  constructor(params: { pm: ProcessManager; r2: R2Sync; audit: AuditLogger }) {
    this.pm = params.pm;
    this.r2 = params.r2;
    this.audit = params.audit;
    const openrouterApiKey = process.env.OPENROUTER_API_KEY?.trim();
    this.model = process.env.AGENT_MODEL?.trim() || "anthropic/claude-sonnet-4";
    this.provider = openrouterApiKey
      ? createOpenAI({
          apiKey: openrouterApiKey,
          baseURL: process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1",
          compatibility: "compatible",
          name: "openrouter"
        })
      : null;
  }

  listPending() {
    return [...this.pending.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  listHistory(limit: number = 50) {
    return this.history.slice(-limit).reverse();
  }

  async confirmPatch(id: string) {
    const p = this.pending.get(id);
    if (!p) throw new Error("patch_not_found");
    const abs = assertRelativePathWithin(OPENCLAW_HOME, p.path);
    const before = await fs.readFile(abs, "utf-8");
    const after = applyUnifiedPatch(before, p.patch);
    if (after === false) throw new Error("patch_failed");
    await fs.writeFile(abs, after, "utf-8");
    this.r2.scheduleFullUpload(OPENCLAW_HOME);
    this.pending.delete(id);
    await this.audit.info("agent.confirm_patch", p.path, { id });
    return { ok: true as const };
  }

  async rejectPatch(id: string) {
    if (!this.pending.has(id)) return { ok: true as const };
    const p = this.pending.get(id)!;
    this.pending.delete(id);
    await this.audit.warn("agent.reject_patch", p.path, { id });
    return { ok: true as const };
  }

  private buildTools(ctx: { mode: "interactive" | "unattended"; emit?: (evt: any) => void }) {
    const maxReadBytes = 50 * 1024;

    return {
      readFile: tool({
        description: "Read a file under /root/.openclaw",
        parameters: z.object({ path: z.string().min(1) }),
        execute: async ({ path: rel }) => {
          const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
          const buf = await fs.readFile(abs);
          if (buf.byteLength > maxReadBytes) throw new Error("file too large");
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
          this.r2.scheduleFullUpload(OPENCLAW_HOME);
          await this.audit.info("agent.writeFile", rel, { bytes: content.length, mode: ctx.mode });
          return { ok: true };
        }
      }),
      applyPatch: tool({
        description: "Propose or apply a unified diff patch to a file under /root/.openclaw. In interactive mode, this tool MUST propose and wait for confirmPatch API call.",
        parameters: z.object({ path: z.string().min(1), patch: z.string().min(1), summary: z.string().optional() }),
        execute: async ({ path: rel, patch, summary }) => {
          if (ctx.mode === "interactive") {
            const id = crypto.randomBytes(10).toString("hex");
            const item: PendingPatch = { id, path: rel, patch, summary, createdAt: nowIso() };
            this.pending.set(id, item);
            ctx.emit?.({ type: "pending_patch", id, path: rel, summary });
            await this.audit.warn("agent.patch_pending", rel, { id, mode: ctx.mode });
            return { pending: true, id };
          }
          const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
          const before = await fs.readFile(abs, "utf-8");
          const after = applyUnifiedPatch(before, patch);
          if (after === false) throw new Error("patch failed");
          await fs.writeFile(abs, after, "utf-8");
          this.r2.scheduleFullUpload(OPENCLAW_HOME);
          await this.audit.info("agent.applyPatch", rel, { mode: ctx.mode });
          return { ok: true };
        }
      }),
      readLog: tool({
        description: "Read recent openclaw logs (max 100 lines)",
        parameters: z.object({ lines: z.number().int().min(1).max(100).default(100) }),
        execute: async ({ lines }) => {
          const logs = this.pm.openclaw.status().recentLogs;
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
      restartOpenclaw: tool({
        description: "Restart openclaw process",
        parameters: z.object({}),
        execute: async () => {
          await this.pm.restartOpenclaw();
          await this.audit.warn("agent.restartOpenclaw", undefined, { mode: ctx.mode });
          return { ok: true };
        }
      }),
      syncToR2: tool({
        description: "Trigger full sync to R2",
        parameters: z.object({}),
        execute: async () => {
          const r = await this.r2.fullUpload(OPENCLAW_HOME);
          await this.audit.info("agent.syncToR2", undefined, { ok: (r as any).ok, mode: ctx.mode });
          return r;
        }
      })
    };
  }

  private systemPrompt() {
    return (
      process.env.AGENT_SYSTEM_PROMPT?.trim() ||
      [
        "你是一个专注于 OpenClaw AI Gateway 的维护 Agent。",
        "你的任务是：诊断 OpenClaw 配置和运行问题，并通过工具调用修复它们。",
        "操作规则：",
        "1. 修改文件前必须先用 readFile 读取当前内容，理解现有配置结构",
        "2. 默认使用 applyPatch 生成最小补丁；interactive 模式下必须等待用户确认后才应用",
        "3. 操作范围严格限制在 /root/.openclaw 目录内",
        "4. 避免输出任何 secrets（API key / token）",
        "5. 最后必须运行健康检查（curl -sS http://127.0.0.1:18789/healthz）确认结果"
      ].join("\n")
    );
  }

  async runSse(params: { message: string; res: any }) {
    if (!this.provider) {
      params.res.write(`data: ${JSON.stringify({ type: "error", message: "OPENROUTER_API_KEY is missing" })}\n\n`);
      params.res.end();
      return;
    }
    const id = crypto.randomBytes(10).toString("hex");
    const pendingForRun: string[] = [];
    const ac = new AbortController();
    params.res.on("close", () => ac.abort());

    const emit = (evt: any) => {
      if (evt?.type === "pending_patch" && typeof evt.id === "string") pendingForRun.push(evt.id);
      params.res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    await this.audit.info("agent.run", undefined, { id, mode: "interactive" });

    const result = streamText({
      model: this.provider(this.model),
      system: this.systemPrompt(),
      messages: [{ role: "user", content: params.message }],
      tools: this.buildTools({ mode: "interactive", emit }),
      maxSteps: 8,
      abortSignal: ac.signal
    });

    emit({ type: "start" });
    try {
      for await (const chunk of result.textStream) emit({ type: "text", text: chunk });
      emit({ type: "done" });
      this.history.push({ id, at: nowIso(), mode: "interactive", message: params.message, pendingPatchIds: pendingForRun, ok: true });
    } catch (e: any) {
      emit({ type: "error", message: e?.message || "agent_failed" });
      this.history.push({ id, at: nowIso(), mode: "interactive", message: params.message, pendingPatchIds: pendingForRun, ok: false });
    } finally {
      params.res.end();
      if (this.history.length > 200) this.history.splice(0, this.history.length - 200);
    }
  }

  async runUnattended(message: string) {
    if (!this.provider) return { ok: false as const, message: "OPENROUTER_API_KEY is missing" };
    const id = crypto.randomBytes(10).toString("hex");
    await this.audit.warn("agent.unattended.run", undefined, { id });
    try {
      const r = await generateText({
        model: this.provider(this.model),
        system: this.systemPrompt(),
        messages: [{ role: "user", content: message }],
        tools: this.buildTools({ mode: "unattended" }),
        maxSteps: 6
      });
      this.history.push({ id, at: nowIso(), mode: "unattended", message, pendingPatchIds: [], ok: true });
      if (this.history.length > 200) this.history.splice(0, this.history.length - 200);
      return { ok: true as const, text: r.text };
    } catch (e: any) {
      this.history.push({ id, at: nowIso(), mode: "unattended", message, pendingPatchIds: [], ok: false });
      if (this.history.length > 200) this.history.splice(0, this.history.length - 200);
      return { ok: false as const, message: e?.message || "agent_failed" };
    }
  }
}

