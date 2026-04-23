// src/index.ts
import fs4 from "fs/promises";
import path5 from "path";
import http from "http";
import express from "express";
import compression from "compression";
import { createProxyMiddleware } from "http-proxy-middleware";
import { z as z3 } from "zod";

// src/auth.ts
import crypto from "crypto";
import jwt from "jsonwebtoken";
import * as cookie from "cookie";
import { z } from "zod";
var JwtPayloadSchema = z.object({
  sub: z.string(),
  iat: z.number(),
  exp: z.number()
});
function issueJwt(params) {
  return jwt.sign({}, params.secret, {
    subject: params.userId,
    expiresIn: params.expiresInSeconds
  });
}
function readJwtFromRequest(req) {
  const auth = req.headers.authorization;
  if (auth && typeof auth === "string") {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m?.[1]) return m[1].trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader && typeof cookieHeader === "string") {
    const parsed = cookie.parse(cookieHeader);
    if (parsed.oc_jwt) return parsed.oc_jwt;
  }
  return null;
}
function verifyJwt(secret, token) {
  const decoded = jwt.verify(token, secret);
  const parsed = JwtPayloadSchema.safeParse(decoded);
  if (!parsed.success) throw new Error("Invalid token");
  const sub = typeof decoded === "object" && decoded && "sub" in decoded ? decoded.sub : void 0;
  if (!sub || typeof sub !== "string") throw new Error("Invalid token");
  return { userId: sub };
}
function timingSafeEqualStr(a, b) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}
function createAuthMiddleware(params) {
  return function requireJwt(req, res, next) {
    try {
      const token = readJwtFromRequest(req);
      if (!token) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      req.auth = verifyJwt(params.jwtSecret, token);
      next();
    } catch {
      res.status(401).json({ error: "unauthorized" });
    }
  };
}
function setAuthCookie(res, token) {
  const serialized = cookie.serialize("oc_jwt", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    maxAge: 60 * 60 * 24
  });
  res.setHeader("Set-Cookie", serialized);
}
function clearAuthCookie(res) {
  const serialized = cookie.serialize("oc_jwt", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    expires: /* @__PURE__ */ new Date(0)
  });
  res.setHeader("Set-Cookie", serialized);
}

// src/env.ts
import crypto2 from "crypto";
function getGatewayToken() {
  const v = process.env.GATEWAY_TOKEN?.trim();
  if (!v) throw new Error("GATEWAY_TOKEN is required");
  return v;
}
function getJwtSecret() {
  const v = process.env.JWT_SECRET?.trim();
  if (v) return v;
  return crypto2.randomBytes(32).toString("hex");
}

// src/agent.ts
import fs from "fs/promises";
import path2 from "path";
import { spawn } from "child_process";
import { streamText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { z as z2 } from "zod";
import { applyPatch as applyUnifiedPatch } from "diff";

// src/paths.ts
import path from "path";
var OPENCLAW_HOME = process.env.OPENCLAW_HOME?.trim() || "/root/.openclaw";
var OPENCLAW_WORKSPACE_DIR = path.join(OPENCLAW_HOME, "workspace");
var OPENCLAW_LOG_DIR = path.join(OPENCLAW_HOME, "logs");
function assertRelativePathWithin(baseDir, relPath) {
  if (relPath.includes("\0")) throw new Error("Invalid path");
  const resolved = path.resolve(baseDir, relPath);
  const base = path.resolve(baseDir);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error("Path out of scope");
  }
  return resolved;
}

// src/agent.ts
function runCmd(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    p.stdout.on("data", (d) => out.push(Buffer.from(d)));
    p.stderr.on("data", (d) => err.push(Buffer.from(d)));
    p.on("exit", (code) => resolve({ code: code ?? 0, stdout: Buffer.concat(out).toString("utf-8"), stderr: Buffer.concat(err).toString("utf-8") }));
  });
}
function createAgent(params) {
  const openrouterApiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.AGENT_MODEL?.trim() || "anthropic/claude-sonnet-4";
  const provider = openrouterApiKey ? createOpenAI({
    apiKey: openrouterApiKey,
    baseURL: process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1",
    compatibility: "compatible",
    name: "openrouter"
  }) : null;
  const tools = {
    readFile: tool({
      description: "Read a file under /root/.openclaw",
      parameters: z2.object({ path: z2.string().min(1) }),
      execute: async ({ path: rel }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
        const buf = await fs.readFile(abs);
        if (buf.byteLength > 50 * 1024) throw new Error("file too large");
        return buf.toString("utf-8");
      }
    }),
    listDir: tool({
      description: "List a directory under /root/.openclaw",
      parameters: z2.object({ dir: z2.string().min(1) }),
      execute: async ({ dir }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, dir);
        const entries = await fs.readdir(abs, { withFileTypes: true });
        const out = await Promise.all(
          entries.map(async (e) => {
            const p = path2.join(abs, e.name);
            const st = await fs.stat(p);
            return { name: e.name, type: e.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtime.toISOString() };
          })
        );
        return out;
      }
    }),
    writeFile: tool({
      description: "Write a file under /root/.openclaw",
      parameters: z2.object({ path: z2.string().min(1), content: z2.string() }),
      execute: async ({ path: rel, content }) => {
        const abs = assertRelativePathWithin(OPENCLAW_HOME, rel);
        await fs.mkdir(path2.dirname(abs), { recursive: true });
        await fs.writeFile(abs, content, "utf-8");
        params.r2.scheduleFullUpload(OPENCLAW_HOME);
        return { ok: true };
      }
    }),
    applyPatch: tool({
      description: "Apply a unified diff patch to a file under /root/.openclaw",
      parameters: z2.object({ path: z2.string().min(1), patch: z2.string().min(1) }),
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
      parameters: z2.object({ lines: z2.number().int().min(1).max(500).default(100) }),
      execute: async ({ lines }) => {
        const logs = params.pm.openclaw.status().recentLogs;
        return logs.slice(-lines).join("\n");
      }
    }),
    runDiagnostic: tool({
      description: "Run a diagnostic command from an allowlist",
      parameters: z2.object({ command: z2.string().min(1) }),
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
      parameters: z2.object({}),
      execute: async () => {
        await params.pm.restartOpenclaw();
        return { ok: true };
      }
    }),
    syncToR2: tool({
      description: "Trigger full sync to R2",
      parameters: z2.object({}),
      execute: async () => {
        const r = await params.r2.fullUpload(OPENCLAW_HOME);
        return r;
      }
    })
  };
  const system = process.env.AGENT_SYSTEM_PROMPT?.trim() || [
    "\u4F60\u662F\u4E00\u4E2A\u4E13\u6CE8\u4E8E OpenClaw AI Gateway \u7684\u7EF4\u62A4 Agent\u3002",
    "\u4F60\u7684\u4EFB\u52A1\u662F\uFF1A\u8BCA\u65AD OpenClaw \u914D\u7F6E\u548C\u8FD0\u884C\u95EE\u9898\uFF0C\u5E76\u901A\u8FC7\u5DE5\u5177\u8C03\u7528\u4FEE\u590D\u5B83\u4EEC\u3002",
    "\u64CD\u4F5C\u89C4\u5219\uFF1A",
    "1. \u4FEE\u6539\u6587\u4EF6\u524D\u5FC5\u987B\u5148\u7528 readFile \u8BFB\u53D6\u5F53\u524D\u5185\u5BB9\uFF0C\u7406\u89E3\u73B0\u6709\u914D\u7F6E\u7ED3\u6784",
    "2. \u4F18\u5148\u4F7F\u7528 applyPatch\uFF08\u6700\u5C0F\u5316\u4FEE\u6539\uFF09\uFF0C\u907F\u514D\u4F7F\u7528 writeFile \u5168\u91CF\u8986\u76D6",
    "3. \u64CD\u4F5C\u8303\u56F4\u4E25\u683C\u9650\u5236\u5728 /root/.openclaw \u76EE\u5F55\u5185",
    "4. \u5728\u53EF\u80FD\u9020\u6210\u4E2D\u65AD\u7684\u64CD\u4F5C\u524D\uFF08\u4F8B\u5982 restartOclaw\uFF09\u5148\u89E3\u91CA\u539F\u56E0\uFF0C\u5E76\u786E\u8BA4\u98CE\u9669",
    "5. \u6BCF\u6B21\u4FEE\u590D\u6700\u540E\u90FD\u8981\u518D\u6B21\u8FD0\u884C\u5065\u5EB7\u68C0\u67E5\uFF08curl -sS http://127.0.0.1:18789/healthz\uFF09\u786E\u8BA4\u7ED3\u679C"
  ].join("\n");
  async function runSse(params2) {
    if (!provider) {
      params2.res.write(`data: ${JSON.stringify({ type: "error", message: "OPENROUTER_API_KEY is missing" })}

`);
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
    params2.res.write(`data: ${JSON.stringify({ type: "start" })}

`);
    for await (const chunk of result.textStream) {
      params2.res.write(`data: ${JSON.stringify({ type: "text", text: chunk })}

`);
    }
    params2.res.write(`data: ${JSON.stringify({ type: "done" })}

`);
    params2.res.end();
  }
  return { runSse };
}

// src/healthMonitor.ts
import { EventEmitter } from "events";
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
var HealthMonitor = class extends EventEmitter {
  pm;
  r2;
  state = {
    openclaw: { ok: false, lastOkAt: null, lastErrorAt: null, message: null },
    openvscode: { ok: false },
    ttyd: { ok: false },
    lastRepair: null
  };
  failureStreak = 0;
  okStreak = 0;
  lastSnapshotAt = null;
  timer = null;
  repairing = false;
  constructor(pm, r2) {
    super();
    this.pm = pm;
    this.r2 = r2;
  }
  snapshot() {
    return { ...this.state };
  }
  start() {
    if (this.timer) return;
    const tick = async () => {
      await this.checkOnce();
    };
    void tick();
    this.timer = setInterval(() => void tick(), 1e4);
  }
  async checkOnce() {
    this.state.openvscode.ok = this.pm.openvscode.status().running;
    this.state.ttyd.ok = this.pm.ttyd.status().running;
    const openclawUrl = process.env.OPENCLAW_HEALTH_URL?.trim() || "http://127.0.0.1:18789/healthz";
    try {
      const res = await fetch(openclawUrl, { method: "GET" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      this.state.openclaw.ok = true;
      this.state.openclaw.lastOkAt = nowIso();
      this.state.openclaw.message = null;
      this.failureStreak = 0;
      this.okStreak += 1;
      if (this.okStreak >= 3) {
        const now = Date.now();
        const since = this.lastSnapshotAt ? now - this.lastSnapshotAt : Infinity;
        if (since > 5 * 60 * 1e3) {
          this.lastSnapshotAt = now;
          void this.r2.createSnapshot(OPENCLAW_HOME).catch(() => {
          });
        }
      }
      this.emit("healthy");
    } catch (e) {
      this.state.openclaw.ok = false;
      this.state.openclaw.lastErrorAt = nowIso();
      this.state.openclaw.message = e?.message || "health check failed";
      this.failureStreak += 1;
      this.okStreak = 0;
      if (this.failureStreak >= 3) {
        this.emit("unhealthy", { streak: this.failureStreak, message: this.state.openclaw.message });
        if (!this.repairing) void this.repair();
      }
    }
  }
  async repair() {
    this.repairing = true;
    try {
      this.state.lastRepair = { at: nowIso(), action: "restart-openclaw", ok: false };
      await this.pm.restartOpenclaw();
      await new Promise((r) => setTimeout(r, 5e3));
      await this.checkOnce();
      if (!this.state.openclaw.ok) {
        this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, message: "still unhealthy" };
        const restored = await this.r2.restoreLatestSnapshot(OPENCLAW_HOME).catch(() => ({ ok: false }));
        if (restored.ok) {
          await this.pm.restartOpenclaw();
          await new Promise((r) => setTimeout(r, 6e3));
          await this.checkOnce();
          this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: this.state.openclaw.ok, message: this.state.openclaw.ok ? "recovered" : "still unhealthy" };
        } else {
          this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, message: "no snapshot" };
        }
      } else {
        this.state.lastRepair = { at: nowIso(), action: "restart-openclaw", ok: true, message: "recovered" };
      }
    } finally {
      this.repairing = false;
    }
  }
};

// src/hfDataset.ts
import fs2 from "fs/promises";
import path3 from "path";
import { spawn as spawn2 } from "child_process";
import * as tar from "tar";
function getCfg() {
  const token = process.env.HF_TOKEN?.trim();
  const repo = process.env.HF_DATASET_REPO?.trim();
  if (!token || !repo) return null;
  const dir = process.env.HF_DATASET_DIR?.trim() || "/tmp/hf-dataset";
  return { token, repo, dir };
}
function run(cmd, args, opts) {
  return new Promise((resolve) => {
    const p = spawn2(cmd, args, { cwd: opts?.cwd, stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    p.stdout.on("data", (d) => out.push(Buffer.from(d)));
    p.stderr.on("data", (d) => err.push(Buffer.from(d)));
    p.on("exit", (code) => resolve({ code: code ?? 0, stdout: Buffer.concat(out).toString("utf-8"), stderr: Buffer.concat(err).toString("utf-8") }));
  });
}
var HfDatasetArchive = class {
  cfg = getCfg();
  enabled() {
    return !!this.cfg;
  }
  remoteUrl() {
    if (!this.cfg) throw new Error("hf disabled");
    const token = encodeURIComponent(this.cfg.token);
    return `https://user:${token}@huggingface.co/datasets/${this.cfg.repo}`;
  }
  async ensureRepo() {
    if (!this.cfg) throw new Error("hf disabled");
    await fs2.mkdir(this.cfg.dir, { recursive: true });
    const gitDir = path3.join(this.cfg.dir, ".git");
    try {
      await fs2.stat(gitDir);
      await run("git", ["fetch", "--all", "--prune"], { cwd: this.cfg.dir });
      return;
    } catch {
    }
    await fs2.rm(this.cfg.dir, { recursive: true, force: true });
    await fs2.mkdir(path3.dirname(this.cfg.dir), { recursive: true });
    const r = await run("git", ["clone", "--depth", "50", this.remoteUrl(), this.cfg.dir]);
    if (r.code !== 0) throw new Error("failed to clone dataset repo");
    await run("git", ["config", "user.email", "openclaw-admin@local"], { cwd: this.cfg.dir });
    await run("git", ["config", "user.name", "openclaw-admin"], { cwd: this.cfg.dir });
  }
  async archiveOpenclaw() {
    if (!this.cfg) return { ok: false, message: "hf disabled" };
    await this.ensureRepo();
    const archiveDir = path3.join(this.cfg.dir, "archives");
    await fs2.mkdir(archiveDir, { recursive: true });
    const file = path3.join(archiveDir, "openclaw.tar.gz");
    await tar.create({ gzip: true, file, cwd: path3.dirname(OPENCLAW_HOME) }, [path3.basename(OPENCLAW_HOME)]);
    await run("git", ["add", "archives/openclaw.tar.gz"], { cwd: this.cfg.dir });
    const msg = `archive ${(/* @__PURE__ */ new Date()).toISOString()}`;
    const c = await run("git", ["commit", "-m", msg], { cwd: this.cfg.dir });
    if (c.code !== 0 && !c.stderr.includes("nothing to commit")) throw new Error("git commit failed");
    const p = await run("git", ["push", "origin", "HEAD:main"], { cwd: this.cfg.dir });
    if (p.code !== 0) throw new Error("git push failed");
    const head = await run("git", ["rev-parse", "HEAD"], { cwd: this.cfg.dir });
    return { ok: true, commit: head.stdout.trim() };
  }
  async listArchives(limit = 20) {
    if (!this.cfg) return { ok: false, message: "hf disabled" };
    await this.ensureRepo();
    const r = await run("git", ["log", `-n`, String(limit), "--pretty=format:%H	%ct	%s"], { cwd: this.cfg.dir });
    if (r.code !== 0) throw new Error("git log failed");
    const items = r.stdout.split("\n").filter(Boolean).map((line) => {
      const [hash, ct, ...msg] = line.split("	");
      const ts = new Date(Number(ct) * 1e3).toISOString();
      return { commit: hash, at: ts, message: msg.join("	") };
    });
    return { ok: true, data: items };
  }
  async rollbackTo(commit, targetDir = OPENCLAW_HOME) {
    if (!this.cfg) return { ok: false, message: "hf disabled" };
    await this.ensureRepo();
    const c = await run("git", ["checkout", "--force", commit], { cwd: this.cfg.dir });
    if (c.code !== 0) throw new Error("git checkout failed");
    const file = path3.join(this.cfg.dir, "archives", "openclaw.tar.gz");
    await fs2.rm(targetDir, { recursive: true, force: true });
    await fs2.mkdir(path3.dirname(targetDir), { recursive: true });
    await tar.extract({ file, cwd: path3.dirname(targetDir) });
    return { ok: true };
  }
};

// src/processManager.ts
import { spawn as spawn3 } from "child_process";
import { EventEmitter as EventEmitter2 } from "events";
function nowIso2() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
var ManagedProcess = class extends EventEmitter2 {
  name;
  child = null;
  logs = [];
  lastExit = null;
  constructor(name) {
    super();
    this.name = name;
  }
  status() {
    return {
      name: this.name,
      pid: this.child?.pid ?? null,
      running: !!this.child && !this.child.killed,
      lastExit: this.lastExit,
      recentLogs: [...this.logs]
    };
  }
  pushLog(line) {
    const cleaned = line.replace(/\r?\n$/, "");
    this.logs.push(`[${nowIso2()}] ${cleaned}`);
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    this.emit("log", cleaned);
  }
  start(cmd, args, opts) {
    if (this.child) return;
    const child = spawn3(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      cwd: opts?.cwd,
      env: opts?.env ?? process.env
    });
    this.child = child;
    child.stdout?.on("data", (d) => this.pushLog(d.toString("utf-8")));
    child.stderr?.on("data", (d) => this.pushLog(d.toString("utf-8")));
    child.on("exit", (code, signal) => {
      this.lastExit = { code, signal, at: nowIso2() };
      this.child = null;
      this.emit("exit", { code, signal });
    });
  }
  async stop(graceMs) {
    const child = this.child;
    if (!child) return;
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
        }
        resolve();
      }, graceMs);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
};
var ProcessManager = class {
  openvscode = new ManagedProcess("openvscode");
  ttyd = new ManagedProcess("ttyd");
  openclaw = new ManagedProcess("openclaw");
  disabled = false;
  async startAll(params) {
    this.disabled = (process.env.DISABLE_MANAGED_SERVICES || "").trim() === "1";
    if (this.disabled) return;
    const openvscodeMain = process.env.OPENVSCODE_MAIN?.trim() || "/opt/openvscode-server/out/server-main.js";
    this.openvscode.start("node", [
      openvscodeMain,
      "--port",
      "8080",
      "--host",
      "127.0.0.1",
      "--default-folder",
      process.env.OPENVSCODE_DEFAULT_FOLDER?.trim() || "/root/.openclaw",
      "--connection-token",
      params.gatewayToken,
      "--without-connection-token",
      "false"
    ]);
    this.ttyd.start("ttyd", [
      "-p",
      "7681",
      "-c",
      `admin:${params.gatewayToken}`,
      "-m",
      "2",
      "--cwd",
      process.env.TTYD_CWD?.trim() || "/root/.openclaw",
      "bash"
    ]);
    await this.ensureOpenclawInstalled();
    this.openclaw.start("openclaw", ["start", "--port", "18789"]);
  }
  async ensureOpenclawInstalled() {
    if (this.disabled) return;
    await new Promise((resolve, reject) => {
      const p = spawn3("openclaw", ["--version"], { stdio: "ignore" });
      p.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error("openclaw not installed"));
      });
    }).catch(async () => {
      await new Promise((resolve, reject) => {
        const p = spawn3("npm", ["install", "-g", "openclaw"], { stdio: "pipe" });
        p.on("exit", (code) => {
          if (code === 0) resolve();
          else reject(new Error("failed to install openclaw"));
        });
      });
    });
  }
  async restartOpenclaw() {
    if (this.disabled) return;
    await this.openclaw.stop(12e3);
    this.openclaw.start("openclaw", ["start", "--port", "18789"]);
  }
};

// src/r2Sync.ts
import fs3 from "fs/promises";
import os from "os";
import path4 from "path";
import { Readable } from "stream";
import { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import chokidar from "chokidar";
import * as tar2 from "tar";
function getR2Config() {
  const endpoint = process.env.R2_ENDPOINT?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim();
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) return null;
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    bucket,
    prefixLive: process.env.R2_PREFIX_LIVE?.trim() || "live/",
    prefixLogs: process.env.R2_PREFIX_LOGS?.trim() || "logs/",
    prefixSnapshots: process.env.R2_PREFIX_SNAPSHOTS?.trim() || "snapshots/"
  };
}
async function streamToBuffer(body) {
  if (!body) return Buffer.from("");
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.transformToByteArray === "function") {
    const arr = await body.transformToByteArray();
    return Buffer.from(arr);
  }
  if (body instanceof Readable) {
    const chunks = [];
    for await (const c of body) chunks.push(Buffer.from(c));
    return Buffer.concat(chunks);
  }
  return Buffer.from("");
}
var R2Sync = class {
  cfg;
  client;
  watcher = null;
  timer = null;
  pendingFull = false;
  constructor() {
    this.cfg = getR2Config();
    this.client = this.cfg ? new S3Client({
      region: "auto",
      endpoint: this.cfg.endpoint,
      credentials: { accessKeyId: this.cfg.accessKeyId, secretAccessKey: this.cfg.secretAccessKey }
    }) : null;
  }
  enabled() {
    return !!this.cfg && !!this.client;
  }
  async restoreToLocal(baseDir = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false, message: "r2 disabled" };
    await fs3.mkdir(baseDir, { recursive: true });
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixLive }));
    const contents = listed.Contents || [];
    for (const obj of contents) {
      const key = obj.Key;
      if (!key || !key.startsWith(this.cfg.prefixLive)) continue;
      const rel = key.slice(this.cfg.prefixLive.length);
      if (!rel || rel.endsWith("/")) continue;
      const local = path4.join(baseDir, rel);
      await fs3.mkdir(path4.dirname(local), { recursive: true });
      const got = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      const buf = await streamToBuffer(got.Body);
      await fs3.writeFile(local, buf);
    }
    return { ok: true };
  }
  async putObject(relPath, content) {
    if (!this.cfg || !this.client) return;
    const key = this.cfg.prefixLive + relPath.replace(/^\/+/, "");
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: content }));
  }
  async deleteObject(relPath) {
    if (!this.cfg || !this.client) return;
    const key = this.cfg.prefixLive + relPath.replace(/^\/+/, "");
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }
  scheduleFullUpload(baseDir = OPENCLAW_HOME, delayMs = 5e3) {
    if (!this.cfg || !this.client) return;
    this.pendingFull = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.fullUpload(baseDir);
    }, delayMs);
  }
  async fullUpload(baseDir = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false, message: "r2 disabled" };
    this.pendingFull = false;
    const files = [];
    const walk = async (dir) => {
      const entries = await fs3.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const p = path4.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) files.push(p);
      }
    };
    await walk(baseDir);
    let bytes = 0;
    for (const file of files) {
      const rel = path4.relative(baseDir, file).replaceAll(path4.sep, "/");
      const buf = await fs3.readFile(file);
      bytes += buf.length;
      await this.putObject(rel, buf);
    }
    return { ok: true, files: files.length, bytes };
  }
  async createSnapshot(baseDir = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false, message: "r2 disabled" };
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const key = `${this.cfg.prefixSnapshots}${stamp}.tar.gz`;
    const tmp = path4.join(os.tmpdir(), `openclaw-snap-${stamp}.tar.gz`);
    await tar2.create({ gzip: true, file: tmp, cwd: path4.dirname(baseDir) }, [path4.basename(baseDir)]);
    const buf = await fs3.readFile(tmp);
    await fs3.rm(tmp, { force: true });
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: buf }));
    await this.pruneSnapshots(10);
    return { ok: true, key };
  }
  async restoreLatestSnapshot(baseDir = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false, message: "r2 disabled" };
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixSnapshots }));
    const items = (listed.Contents || []).filter((o) => o.Key && o.Key.endsWith(".tar.gz"));
    if (items.length === 0) return { ok: false, message: "no snapshots" };
    items.sort((a, b) => (b.LastModified?.getTime() || 0) - (a.LastModified?.getTime() || 0));
    const key = items[0].Key;
    const got = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
    const buf = await streamToBuffer(got.Body);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const tmp = path4.join(os.tmpdir(), `openclaw-restore-${stamp}.tar.gz`);
    await fs3.writeFile(tmp, buf);
    await fs3.rm(baseDir, { recursive: true, force: true });
    await fs3.mkdir(path4.dirname(baseDir), { recursive: true });
    await tar2.extract({ file: tmp, cwd: path4.dirname(baseDir) });
    await fs3.rm(tmp, { force: true });
    return { ok: true, key };
  }
  async pruneSnapshots(max) {
    if (!this.cfg || !this.client) return;
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixSnapshots }));
    const items = (listed.Contents || []).filter((o) => o.Key && o.Key.endsWith(".tar.gz") && o.LastModified);
    if (items.length <= max) return;
    items.sort((a, b) => (a.LastModified.getTime() || 0) - (b.LastModified.getTime() || 0));
    const toDelete = items.slice(0, items.length - max);
    for (const o of toDelete) {
      if (!o.Key) continue;
      await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: o.Key }));
    }
  }
  startWatcher(baseDir = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return;
    if (this.watcher) return;
    this.watcher = chokidar.watch(baseDir, {
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 50 }
    });
    this.watcher.on("add", (p) => this.onChanged(baseDir, p));
    this.watcher.on("change", (p) => this.onChanged(baseDir, p));
    this.watcher.on("unlink", (p) => this.onDeleted(baseDir, p));
  }
  onChanged(baseDir, filePath) {
    const rel = path4.relative(baseDir, filePath).replaceAll(path4.sep, "/");
    void fs3.readFile(filePath).then((buf) => this.putObject(rel, buf)).then(() => this.scheduleFullUpload(baseDir)).catch(() => this.scheduleFullUpload(baseDir));
  }
  onDeleted(baseDir, filePath) {
    const rel = path4.relative(baseDir, filePath).replaceAll(path4.sep, "/");
    void this.deleteObject(rel).catch(() => {
    });
  }
};

// src/index.ts
async function ensureDefaults() {
  await fs4.mkdir(OPENCLAW_HOME, { recursive: true });
  await fs4.mkdir(OPENCLAW_WORKSPACE_DIR, { recursive: true });
  await fs4.mkdir(OPENCLAW_LOG_DIR, { recursive: true });
  const openclawJson = path5.join(OPENCLAW_HOME, "openclaw.json");
  try {
    await fs4.stat(openclawJson);
  } catch {
    await fs4.writeFile(openclawJson, JSON.stringify({ providers: [] }, null, 2), "utf-8");
  }
}
function maskKey(v) {
  const s = v.trim();
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}
async function readJsonFile(file) {
  const raw = await fs4.readFile(file, "utf-8");
  return JSON.parse(raw);
}
async function writeJsonFile(file, data) {
  await fs4.writeFile(file, JSON.stringify(data, null, 2), "utf-8");
}
async function computeActivity() {
  const end = /* @__PURE__ */ new Date();
  const days = 365;
  const map = /* @__PURE__ */ new Map();
  for (let i = 0; i < days; i++) {
    const d = new Date(end.getTime() - (days - 1 - i) * 24 * 60 * 60 * 1e3);
    map.set(d.toISOString().slice(0, 10), 0);
  }
  try {
    const files = await fs4.readdir(OPENCLAW_LOG_DIR);
    const logFiles = files.filter((f) => f.endsWith(".log") || f.endsWith(".txt") || f.endsWith(".jsonl"));
    for (const file of logFiles) {
      const p = path5.join(OPENCLAW_LOG_DIR, file);
      const content = await fs4.readFile(p, "utf-8");
      for (const m of content.matchAll(/(\\d{4}-\\d{2}-\\d{2})/g)) {
        const date = m[1];
        if (!map.has(date)) continue;
        map.set(date, (map.get(date) || 0) + 1);
      }
    }
  } catch {
  }
  return [...map.entries()].map(([date, count]) => ({ date, count }));
}
var LoginSchema = z3.object({ password: z3.string().min(1) });
var WriteFileSchema = z3.object({ path: z3.string().min(1), content: z3.string() });
var ProviderSchema = z3.object({
  name: z3.string().min(1),
  baseUrl: z3.string().url(),
  apiKey: z3.string().optional(),
  defaultModel: z3.string().optional()
});
var TestProviderSchema = z3.object({
  baseUrl: z3.string().url(),
  apiKey: z3.string().min(1),
  model: z3.string().optional()
});
var RollbackSchema = z3.object({ commit: z3.string().min(7) });
var AgentRunSchema = z3.object({ message: z3.string().min(1) });
async function main() {
  const gatewayToken = getGatewayToken();
  const jwtSecret = getJwtSecret();
  await ensureDefaults();
  const r2 = new R2Sync();
  await r2.restoreToLocal(OPENCLAW_HOME);
  r2.startWatcher(OPENCLAW_HOME);
  const pm = new ProcessManager();
  await pm.startAll({ gatewayToken });
  const health = new HealthMonitor(pm, r2);
  health.start();
  const agent = createAgent({ pm, r2 });
  const hf = new HfDatasetArchive();
  const app = express();
  app.disable("x-powered-by");
  app.use(compression());
  app.use(express.json({ limit: "2mb" }));
  const requireJwt = createAuthMiddleware({ jwtSecret });
  app.post("/api/auth/login", (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    if (!timingSafeEqualStr(parsed.data.password, gatewayToken)) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    const token = issueJwt({ secret: jwtSecret, userId: "admin", expiresInSeconds: 60 * 60 * 24 });
    setAuthCookie(res, token);
    res.json({ token, expiresInSeconds: 60 * 60 * 24 });
  });
  app.post("/api/auth/logout", (_req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });
  app.get("/api/health", requireJwt, (_req, res) => {
    res.json({ data: health.snapshot(), processes: { openvscode: pm.openvscode.status(), ttyd: pm.ttyd.status(), openclaw: pm.openclaw.status() } });
  });
  app.get("/api/stats/activity", requireJwt, async (_req, res) => {
    res.json({ data: await computeActivity() });
  });
  app.get("/api/files/list", requireJwt, async (req, res) => {
    const dir = typeof req.query.dir === "string" ? req.query.dir : "workspace";
    const abs = assertRelativePathWithin(OPENCLAW_HOME, dir);
    const items = await fs4.readdir(abs, { withFileTypes: true });
    const files = items.filter((e) => e.isFile()).map((e) => e.name);
    res.json({ data: files });
  });
  app.get("/api/files/read", requireJwt, async (req, res) => {
    const p = typeof req.query.path === "string" ? req.query.path : "";
    if (!p) {
      res.status(400).json({ error: "missing_path" });
      return;
    }
    const abs = assertRelativePathWithin(OPENCLAW_HOME, p);
    const buf = await fs4.readFile(abs);
    if (buf.byteLength > 200 * 1024) {
      res.status(413).json({ error: "file_too_large" });
      return;
    }
    res.json({ data: buf.toString("utf-8") });
  });
  app.post("/api/files/write", requireJwt, async (req, res) => {
    const parsed = WriteFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    const abs = assertRelativePathWithin(OPENCLAW_HOME, parsed.data.path);
    await fs4.mkdir(path5.dirname(abs), { recursive: true });
    await fs4.writeFile(abs, parsed.data.content, "utf-8");
    r2.scheduleFullUpload(OPENCLAW_HOME);
    res.json({ ok: true });
  });
  app.delete("/api/files/delete", requireJwt, async (req, res) => {
    const p = typeof req.query.path === "string" ? req.query.path : "";
    if (!p) {
      res.status(400).json({ error: "missing_path" });
      return;
    }
    const abs = assertRelativePathWithin(OPENCLAW_HOME, p);
    await fs4.rm(abs, { force: true });
    r2.scheduleFullUpload(OPENCLAW_HOME);
    res.json({ ok: true });
  });
  app.get("/api/config/providers", requireJwt, async (_req, res) => {
    const file = path5.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    const data = providers.map((p) => ({
      name: String(p.name || ""),
      baseUrl: String(p.baseUrl || ""),
      apiKeyMasked: p.apiKey ? maskKey(String(p.apiKey)) : "",
      defaultModel: p.defaultModel ? String(p.defaultModel) : ""
    }));
    res.json({ data });
  });
  app.post("/api/config/providers", requireJwt, async (req, res) => {
    const parsed = ProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    const file = path5.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    const idx = providers.findIndex((p) => String(p.name) === parsed.data.name);
    const apiKey = (parsed.data.apiKey || "").trim();
    if (idx < 0 && !apiKey) {
      res.status(400).json({ error: "missing_api_key" });
      return;
    }
    const prev = idx >= 0 ? providers[idx] : {};
    const item = {
      ...prev,
      name: parsed.data.name,
      baseUrl: parsed.data.baseUrl,
      apiKey: apiKey ? apiKey : prev.apiKey,
      defaultModel: parsed.data.defaultModel
    };
    if (idx >= 0) providers[idx] = item;
    else providers.push(item);
    json.providers = providers;
    await writeJsonFile(file, json);
    r2.scheduleFullUpload(OPENCLAW_HOME);
    res.json({ ok: true });
  });
  app.delete("/api/config/providers/:name", requireJwt, async (req, res) => {
    const name = String(req.params.name || "");
    const file = path5.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    json.providers = providers.filter((p) => String(p.name) !== name);
    await writeJsonFile(file, json);
    r2.scheduleFullUpload(OPENCLAW_HOME);
    res.json({ ok: true });
  });
  app.post("/api/config/test-provider", requireJwt, async (req, res) => {
    const parsed = TestProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    const start = Date.now();
    const url = new URL("/chat/completions", parsed.data.baseUrl);
    const body = {
      model: parsed.data.model || "gpt-3.5-turbo",
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 8
    };
    const r = await fetch(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${parsed.data.apiKey}` },
      body: JSON.stringify(body)
    });
    const latencyMs = Date.now() - start;
    const text = await r.text();
    res.json({ ok: r.ok, status: r.status, latencyMs, body: text.slice(0, 4e3) });
  });
  app.post("/api/control/restart", requireJwt, async (_req, res) => {
    await pm.restartOpenclaw();
    res.json({ ok: true });
  });
  app.post("/api/control/update", requireJwt, async (_req, res) => {
    const { spawn: spawn4 } = await import("child_process");
    const p = await new Promise((resolve) => {
      const child = spawn4("npm", ["install", "-g", "openclaw@latest"], { stdio: "ignore" });
      child.on("exit", (code) => resolve({ code: code ?? 1 }));
    });
    if (p.code !== 0) {
      res.status(500).json({ ok: false, error: "update_failed" });
      return;
    }
    await pm.restartOpenclaw();
    res.json({ ok: true });
  });
  app.get("/api/control/version", requireJwt, async (_req, res) => {
    const { spawn: spawn4 } = await import("child_process");
    const run2 = (cmd, args) => new Promise((resolve) => {
      const p = spawn4(cmd, args, { stdio: ["ignore", "pipe", "ignore"] });
      const out = [];
      p.stdout.on("data", (d) => out.push(Buffer.from(d)));
      p.on("exit", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString("utf-8").trim() }));
    });
    const o = await run2("openclaw", ["--version"]);
    res.json({ data: { openclaw: o.code === 0 ? o.stdout : null, node: process.version, platform: process.platform, arch: process.arch } });
  });
  app.post("/api/control/sync-r2", requireJwt, async (_req, res) => {
    const r = await r2.fullUpload(OPENCLAW_HOME);
    res.json(r);
  });
  app.post("/api/control/archive", requireJwt, async (_req, res) => {
    const r = await hf.archiveOpenclaw();
    res.json(r);
  });
  app.get("/api/control/archive-list", requireJwt, async (_req, res) => {
    const r = await hf.listArchives();
    res.json(r);
  });
  app.post("/api/control/rollback", requireJwt, async (req, res) => {
    const parsed = RollbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    const r = await hf.rollbackTo(parsed.data.commit, OPENCLAW_HOME);
    await pm.restartOpenclaw();
    res.json(r);
  });
  app.post("/api/agent/run", requireJwt, async (req, res) => {
    const parsed = AgentRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    res.setHeader("content-type", "text/event-stream");
    res.setHeader("cache-control", "no-cache, no-transform");
    res.setHeader("connection", "keep-alive");
    res.flushHeaders?.();
    await agent.runSse({ message: parsed.data.message, res });
  });
  const editorProxy = createProxyMiddleware({
    target: "http://127.0.0.1:8080",
    changeOrigin: true,
    ws: true,
    pathRewrite: (pathStr, req) => {
      const u = new URL(`http://local${pathStr}`);
      if (!u.searchParams.get("tkn")) u.searchParams.set("tkn", gatewayToken);
      return u.pathname + u.search;
    }
  });
  const terminalProxy = createProxyMiddleware({
    target: "http://127.0.0.1:7681",
    changeOrigin: true,
    ws: true,
    onProxyReq: (proxyReq) => {
      const basic = Buffer.from(`admin:${gatewayToken}`).toString("base64");
      proxyReq.setHeader("authorization", `Basic ${basic}`);
    },
    onProxyReqWs: (proxyReq) => {
      const basic = Buffer.from(`admin:${gatewayToken}`).toString("base64");
      proxyReq.setHeader("authorization", `Basic ${basic}`);
    }
  });
  const openclawProxy = createProxyMiddleware({
    target: "http://127.0.0.1:18789",
    changeOrigin: true,
    ws: true,
    onProxyReq: (proxyReq) => {
      proxyReq.setHeader("authorization", `Bearer ${gatewayToken}`);
    },
    onProxyReqWs: (proxyReq) => {
      proxyReq.setHeader("authorization", `Bearer ${gatewayToken}`);
    }
  });
  app.use("/editor", requireJwt, editorProxy);
  app.use("/terminal", requireJwt, terminalProxy);
  app.use("/openclaw", requireJwt, openclawProxy);
  const webDistCandidates = [
    process.env.WEB_DIST?.trim(),
    path5.resolve(process.cwd(), "web/dist"),
    path5.resolve(process.cwd(), "../web/dist")
  ].filter(Boolean);
  let webDist = webDistCandidates[0];
  for (const c of webDistCandidates) {
    try {
      await fs4.stat(path5.join(c, "index.html"));
      webDist = c;
      break;
    } catch {
    }
  }
  app.use(express.static(webDist, { fallthrough: true }));
  app.get(/.*/, (_req, res) => res.sendFile(path5.join(webDist, "index.html")));
  const port = Number(process.env.PORT || 7860);
  const server = http.createServer(app);
  server.on("upgrade", (req, socket, head) => {
    const url = req.url || "";
    if (url.startsWith("/editor")) editorProxy.upgrade(req, socket, head);
    else if (url.startsWith("/terminal")) terminalProxy.upgrade(req, socket, head);
    else if (url.startsWith("/openclaw")) openclawProxy.upgrade(req, socket, head);
    else socket.destroy();
  });
  server.listen(port, "0.0.0.0");
}
main().catch((e) => {
  process.stderr.write(String(e?.stack || e) + "\n");
  process.exit(1);
});
//# sourceMappingURL=index.js.map