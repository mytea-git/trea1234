import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import * as tar from "tar";
import { OPENCLAW_HOME } from "./paths.js";

type HfCfg = { token: string; repo: string; dir: string };

function getCfg(): HfCfg | null {
  const token = process.env.HF_TOKEN?.trim();
  const repo = process.env.HF_DATASET_REPO?.trim();
  if (!token || !repo) return null;
  const dir = process.env.HF_DATASET_DIR?.trim() || "/tmp/hf-dataset";
  return { token, repo, dir };
}

function run(cmd: string, args: string[], opts?: { cwd?: string }) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const p = spawn(cmd, args, { cwd: opts?.cwd, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout.on("data", (d) => out.push(Buffer.from(d)));
    p.stderr.on("data", (d) => err.push(Buffer.from(d)));
    p.on("exit", (code) => resolve({ code: code ?? 0, stdout: Buffer.concat(out).toString("utf-8"), stderr: Buffer.concat(err).toString("utf-8") }));
  });
}

export class HfDatasetArchive {
  private cfg = getCfg();

  enabled() {
    return !!this.cfg;
  }

  private remoteUrl() {
    if (!this.cfg) throw new Error("hf disabled");
    const token = encodeURIComponent(this.cfg.token);
    return `https://user:${token}@huggingface.co/datasets/${this.cfg.repo}`;
  }

  private async ensureRepo() {
    if (!this.cfg) throw new Error("hf disabled");
    await fs.mkdir(this.cfg.dir, { recursive: true });
    const gitDir = path.join(this.cfg.dir, ".git");
    try {
      await fs.stat(gitDir);
      await run("git", ["fetch", "--all", "--prune"], { cwd: this.cfg.dir });
      return;
    } catch {}
    await fs.rm(this.cfg.dir, { recursive: true, force: true });
    await fs.mkdir(path.dirname(this.cfg.dir), { recursive: true });
    const r = await run("git", ["clone", "--depth", "50", this.remoteUrl(), this.cfg.dir]);
    if (r.code !== 0) throw new Error("failed to clone dataset repo");
    await run("git", ["config", "user.email", "openclaw-admin@local"], { cwd: this.cfg.dir });
    await run("git", ["config", "user.name", "openclaw-admin"], { cwd: this.cfg.dir });
  }

  async archiveOpenclaw() {
    if (!this.cfg) return { ok: false as const, message: "hf disabled" };
    await this.ensureRepo();
    const archiveDir = path.join(this.cfg.dir, "archives");
    await fs.mkdir(archiveDir, { recursive: true });
    const file = path.join(archiveDir, "openclaw.tar.gz");
    await tar.create({ gzip: true, file, cwd: path.dirname(OPENCLAW_HOME) }, [path.basename(OPENCLAW_HOME)]);
    await run("git", ["add", "archives/openclaw.tar.gz"], { cwd: this.cfg.dir });
    const msg = `archive ${new Date().toISOString()}`;
    const c = await run("git", ["commit", "-m", msg], { cwd: this.cfg.dir });
    if (c.code !== 0 && !c.stderr.includes("nothing to commit")) throw new Error("git commit failed");
    const p = await run("git", ["push", "origin", "HEAD:main"], { cwd: this.cfg.dir });
    if (p.code !== 0) throw new Error("git push failed");
    const head = await run("git", ["rev-parse", "HEAD"], { cwd: this.cfg.dir });
    return { ok: true as const, commit: head.stdout.trim() };
  }

  async listArchives(limit: number = 20) {
    if (!this.cfg) return { ok: false as const, message: "hf disabled" };
    await this.ensureRepo();
    const r = await run("git", ["log", `-n`, String(limit), "--pretty=format:%H\t%ct\t%s"], { cwd: this.cfg.dir });
    if (r.code !== 0) throw new Error("git log failed");
    const items = r.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, ct, ...msg] = line.split("\t");
        const ts = new Date(Number(ct) * 1000).toISOString();
        return { commit: hash, at: ts, message: msg.join("\t") };
      });
    return { ok: true as const, data: items };
  }

  async rollbackTo(commit: string, targetDir: string = OPENCLAW_HOME) {
    if (!this.cfg) return { ok: false as const, message: "hf disabled" };
    await this.ensureRepo();
    const c = await run("git", ["checkout", "--force", commit], { cwd: this.cfg.dir });
    if (c.code !== 0) throw new Error("git checkout failed");
    const file = path.join(this.cfg.dir, "archives", "openclaw.tar.gz");
    await fs.rm(targetDir, { recursive: true, force: true });
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    await tar.extract({ file, cwd: path.dirname(targetDir) });
    return { ok: true as const };
  }
}

