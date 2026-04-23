import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import express from "express";
import compression from "compression";
import { createProxyMiddleware } from "http-proxy-middleware";
import { z } from "zod";
import { createAuthMiddleware, clearAuthCookie, issueJwt, setAuthCookie, timingSafeEqualStr } from "./auth.js";
import { getGatewayToken, getJwtSecret } from "./env.js";
import { createAgent } from "./agent.js";
import { HealthMonitor } from "./healthMonitor.js";
import { HfDatasetArchive } from "./hfDataset.js";
import { ProcessManager } from "./processManager.js";
import { R2Sync } from "./r2Sync.js";
import { OPENCLAW_HOME, OPENCLAW_LOG_DIR, OPENCLAW_WORKSPACE_DIR, assertRelativePathWithin } from "./paths.js";

async function ensureDefaults() {
  await fs.mkdir(OPENCLAW_HOME, { recursive: true });
  await fs.mkdir(OPENCLAW_WORKSPACE_DIR, { recursive: true });
  await fs.mkdir(OPENCLAW_LOG_DIR, { recursive: true });
  const openclawJson = path.join(OPENCLAW_HOME, "openclaw.json");
  try {
    await fs.stat(openclawJson);
  } catch {
    await fs.writeFile(openclawJson, JSON.stringify({ providers: [] }, null, 2), "utf-8");
  }
}

function maskKey(v: string) {
  const s = v.trim();
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

async function readJsonFile(file: string) {
  const raw = await fs.readFile(file, "utf-8");
  return JSON.parse(raw);
}

async function writeJsonFile(file: string, data: any) {
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf-8");
}

async function computeActivity() {
  const end = new Date();
  const days = 365;
  const map = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date(end.getTime() - (days - 1 - i) * 24 * 60 * 60 * 1000);
    map.set(d.toISOString().slice(0, 10), 0);
  }
  try {
    const files = await fs.readdir(OPENCLAW_LOG_DIR);
    const logFiles = files.filter((f) => f.endsWith(".log") || f.endsWith(".txt") || f.endsWith(".jsonl"));
    for (const file of logFiles) {
      const p = path.join(OPENCLAW_LOG_DIR, file);
      const content = await fs.readFile(p, "utf-8");
      for (const m of content.matchAll(/(\\d{4}-\\d{2}-\\d{2})/g)) {
        const date = m[1];
        if (!map.has(date)) continue;
        map.set(date, (map.get(date) || 0) + 1);
      }
    }
  } catch {}
  return [...map.entries()].map(([date, count]) => ({ date, count }));
}

const LoginSchema = z.object({ password: z.string().min(1) });
const WriteFileSchema = z.object({ path: z.string().min(1), content: z.string() });
const ProviderSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.string().url(),
  apiKey: z.string().optional(),
  defaultModel: z.string().optional()
});
const TestProviderSchema = z.object({
  baseUrl: z.string().url(),
  apiKey: z.string().min(1),
  model: z.string().optional()
});
const RollbackSchema = z.object({ commit: z.string().min(7) });
const AgentRunSchema = z.object({ message: z.string().min(1) });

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
    const items = await fs.readdir(abs, { withFileTypes: true });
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
    const buf = await fs.readFile(abs);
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
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, parsed.data.content, "utf-8");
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
    await fs.rm(abs, { force: true });
    r2.scheduleFullUpload(OPENCLAW_HOME);
    res.json({ ok: true });
  });

  app.get("/api/config/providers", requireJwt, async (_req, res) => {
    const file = path.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    const data = providers.map((p: any) => ({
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
    const file = path.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    const idx = providers.findIndex((p: any) => String(p.name) === parsed.data.name);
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
    const file = path.join(OPENCLAW_HOME, "openclaw.json");
    const json = await readJsonFile(file);
    const providers = Array.isArray(json.providers) ? json.providers : [];
    json.providers = providers.filter((p: any) => String(p.name) !== name);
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
    res.json({ ok: r.ok, status: r.status, latencyMs, body: text.slice(0, 4000) });
  });

  app.post("/api/control/restart", requireJwt, async (_req, res) => {
    await pm.restartOpenclaw();
    res.json({ ok: true });
  });

  app.post("/api/control/update", requireJwt, async (_req, res) => {
    const { spawn } = await import("node:child_process");
    const p = await new Promise<{ code: number }>((resolve) => {
      const child = spawn("npm", ["install", "-g", "openclaw@latest"], { stdio: "ignore" });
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
    const { spawn } = await import("node:child_process");
    const run = (cmd: string, args: string[]) =>
      new Promise<{ code: number; stdout: string }>((resolve) => {
        const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "ignore"] });
        const out: Buffer[] = [];
        p.stdout.on("data", (d) => out.push(Buffer.from(d)));
        p.on("exit", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString("utf-8").trim() }));
      });
    const o = await run("openclaw", ["--version"]);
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
    path.resolve(process.cwd(), "web/dist"),
    path.resolve(process.cwd(), "../web/dist")
  ].filter(Boolean) as string[];
  let webDist = webDistCandidates[0];
  for (const c of webDistCandidates) {
    try {
      await fs.stat(path.join(c, "index.html"));
      webDist = c;
      break;
    } catch {}
  }
  app.use(express.static(webDist, { fallthrough: true }));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));

  const port = Number(process.env.PORT || 7860);
  const server = http.createServer(app);

  server.on("upgrade", (req, socket, head) => {
    const url = req.url || "";
    if (url.startsWith("/editor")) (editorProxy as any).upgrade(req, socket, head);
    else if (url.startsWith("/terminal")) (terminalProxy as any).upgrade(req, socket, head);
    else if (url.startsWith("/openclaw")) (openclawProxy as any).upgrade(req, socket, head);
    else socket.destroy();
  });

  server.listen(port, "0.0.0.0");
}

main().catch((e) => {
  process.stderr.write(String(e?.stack || e) + "\n");
  process.exit(1);
});
