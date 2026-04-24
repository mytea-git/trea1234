import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

export type ServiceName = "openvscode" | "ttyd" | "openclaw";

type ProcStatus = {
  name: ServiceName;
  pid: number | null;
  running: boolean;
  lastExit: { code: number | null; signal: NodeJS.Signals | null; at: string; error?: string } | null;
  recentLogs: string[];
};

function nowIso() {
  return new Date().toISOString();
}

export class ManagedProcess extends EventEmitter {
  readonly name: ServiceName;
  private child: ReturnType<typeof spawn> | null = null;
  private logs: string[] = [];
  private lastExit: ProcStatus["lastExit"] = null;

  constructor(name: ServiceName) {
    super();
    this.name = name;
  }

  status(): ProcStatus {
    return {
      name: this.name,
      pid: this.child?.pid ?? null,
      running: !!this.child && !this.child.killed,
      lastExit: this.lastExit,
      recentLogs: [...this.logs]
    };
  }

  private pushLog(line: string) {
    const cleaned = line.replace(/\r?\n$/, "");
    this.logs.push(`[${nowIso()}] ${cleaned}`);
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    this.emit("log", cleaned);
  }

  start(cmd: string, args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv }) {
    if (this.child) return;
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], cwd: opts?.cwd, env: opts?.env ?? process.env });
    this.child = child;
    child.stdout?.on("data", (d) => this.pushLog(d.toString("utf-8")));
    child.stderr?.on("data", (d) => this.pushLog(d.toString("utf-8")));
    child.on("error", (e) => {
      this.lastExit = { code: null, signal: null, at: nowIso(), error: e.message };
      this.child = null;
      this.emit("exit", { code: null, signal: null });
    });
    child.on("exit", (code, signal) => {
      this.lastExit = { code, signal, at: nowIso() };
      this.child = null;
      this.emit("exit", { code, signal });
    });
  }

  async stop(graceMs: number) {
    const child = this.child;
    if (!child) return;
    child.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {}
        resolve();
      }, graceMs);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
      child.once("error", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

export class ProcessManager {
  openvscode = new ManagedProcess("openvscode");
  ttyd = new ManagedProcess("ttyd");
  openclaw = new ManagedProcess("openclaw");
  private disabled = false;

  async startAll(params: { gatewayToken: string }) {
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

  private async ensureOpenclawInstalled() {
    if (this.disabled) return;
    await new Promise<void>((resolve, reject) => {
      const p = spawn("openclaw", ["--version"], { stdio: "ignore" });
      p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("openclaw not installed"))));
      p.on("error", () => reject(new Error("openclaw not installed")));
    }).catch(async () => {
      await new Promise<void>((resolve, reject) => {
        const p = spawn("npm", ["install", "-g", "openclaw"], { stdio: "ignore" });
        p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("failed to install openclaw"))));
        p.on("error", () => reject(new Error("failed to install openclaw")));
      });
    });
  }

  async restartOpenclaw() {
    if (this.disabled) return;
    await this.openclaw.stop(12_000);
    this.openclaw.start("openclaw", ["start", "--port", "18789"]);
  }
}

