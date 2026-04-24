import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { S3Client, DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import chokidar from "chokidar";
import * as tar from "tar";
import { OPENCLAW_HOME } from "./paths.js";

type R2Config = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  prefixLive: string;
  prefixLogs: string;
  prefixSnapshots: string;
};

function getR2Config(): R2Config | null {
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

async function streamToBuffer(body: any) {
  if (!body) return Buffer.from("");
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.transformToByteArray === "function") return Buffer.from(await body.transformToByteArray());
  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const c of body) chunks.push(Buffer.from(c));
    return Buffer.concat(chunks);
  }
  return Buffer.from("");
}

export class R2Sync {
  private cfg = getR2Config();
  private client = this.cfg
    ? new S3Client({
        region: "auto",
        endpoint: this.cfg.endpoint,
        credentials: { accessKeyId: this.cfg.accessKeyId, secretAccessKey: this.cfg.secretAccessKey }
      })
    : null;

  private watcher: chokidar.FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;

  enabled() {
    return !!this.cfg && !!this.client;
  }

  async restoreToLocal(baseDir: string = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false as const, message: "r2 disabled" };
    await fs.mkdir(baseDir, { recursive: true });
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixLive }));
    const contents = listed.Contents || [];
    for (const obj of contents) {
      const key = obj.Key;
      if (!key || !key.startsWith(this.cfg.prefixLive)) continue;
      const rel = key.slice(this.cfg.prefixLive.length);
      if (!rel || rel.endsWith("/")) continue;
      const local = path.join(baseDir, rel);
      await fs.mkdir(path.dirname(local), { recursive: true });
      const got = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      const buf = await streamToBuffer(got.Body);
      await fs.writeFile(local, buf);
    }
    return { ok: true as const, restored: contents.length };
  }

  async putLive(relPath: string, content: Buffer) {
    if (!this.cfg || !this.client) return;
    const key = this.cfg.prefixLive + relPath.replace(/^\/+/, "");
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: content }));
  }

  async deleteLive(relPath: string) {
    if (!this.cfg || !this.client) return;
    const key = this.cfg.prefixLive + relPath.replace(/^\/+/, "");
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }

  async putLogObject(fileName: string, content: Buffer) {
    if (!this.cfg || !this.client) return;
    const key = this.cfg.prefixLogs + fileName.replace(/^\/+/, "");
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: content }));
  }

  scheduleFullUpload(baseDir: string = OPENCLAW_HOME, delayMs: number = 5_000) {
    if (!this.cfg || !this.client) return;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.fullUpload(baseDir);
    }, delayMs);
  }

  async fullUpload(baseDir: string = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false as const, message: "r2 disabled" };
    const files: string[] = [];
    const walk = async (dir: string) => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) files.push(p);
      }
    };
    await walk(baseDir);
    let bytes = 0;
    for (const file of files) {
      const rel = path.relative(baseDir, file).replaceAll(path.sep, "/");
      const buf = await fs.readFile(file);
      bytes += buf.length;
      await this.putLive(rel, buf);
    }
    return { ok: true as const, files: files.length, bytes };
  }

  startWatcher(baseDir: string = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return;
    if (this.watcher) return;
    this.watcher = chokidar.watch(baseDir, { ignoreInitial: true, persistent: true, awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 50 } });
    this.watcher.on("add", (p) => this.onChanged(baseDir, p));
    this.watcher.on("change", (p) => this.onChanged(baseDir, p));
    this.watcher.on("unlink", (p) => this.onDeleted(baseDir, p));
  }

  private onChanged(baseDir: string, filePath: string) {
    const rel = path.relative(baseDir, filePath).replaceAll(path.sep, "/");
    void fs
      .readFile(filePath)
      .then((buf) => this.putLive(rel, buf))
      .then(() => this.scheduleFullUpload(baseDir))
      .catch(() => this.scheduleFullUpload(baseDir));
  }

  private onDeleted(baseDir: string, filePath: string) {
    const rel = path.relative(baseDir, filePath).replaceAll(path.sep, "/");
    void this.deleteLive(rel).catch(() => {});
  }

  async createSnapshot(baseDir: string = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false as const, message: "r2 disabled" };
    const stamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const key = `${this.cfg.prefixSnapshots}${stamp}.tar.gz`;
    const tmp = path.join(os.tmpdir(), `openclaw-snap-${stamp}.tar.gz`);
    await tar.create({ gzip: true, file: tmp, cwd: path.dirname(baseDir) }, [path.basename(baseDir)]);
    const buf = await fs.readFile(tmp);
    await fs.rm(tmp, { force: true });
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: buf }));
    await this.pruneSnapshots(10);
    return { ok: true as const, key };
  }

  async restoreLatestSnapshot(baseDir: string = OPENCLAW_HOME) {
    if (!this.cfg || !this.client) return { ok: false as const, message: "r2 disabled" };
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixSnapshots }));
    const items = (listed.Contents || []).filter((o) => o.Key && o.Key.endsWith(".tar.gz"));
    if (items.length === 0) return { ok: false as const, message: "no snapshots" };
    items.sort((a, b) => (b.LastModified?.getTime() || 0) - (a.LastModified?.getTime() || 0));
    const key = items[0].Key!;
    const got = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
    const buf = await streamToBuffer(got.Body);
    const stamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const tmp = path.join(os.tmpdir(), `openclaw-restore-${stamp}.tar.gz`);
    await fs.writeFile(tmp, buf);
    await fs.rm(baseDir, { recursive: true, force: true });
    await fs.mkdir(path.dirname(baseDir), { recursive: true });
    await tar.extract({ file: tmp, cwd: path.dirname(baseDir) });
    await fs.rm(tmp, { force: true });
    return { ok: true as const, key };
  }

  private async pruneSnapshots(max: number) {
    if (!this.cfg || !this.client) return;
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: this.cfg.prefixSnapshots }));
    const items = (listed.Contents || []).filter((o) => o.Key && o.Key.endsWith(".tar.gz") && o.LastModified);
    if (items.length <= max) return;
    items.sort((a, b) => (a.LastModified!.getTime() || 0) - (b.LastModified!.getTime() || 0));
    const toDelete = items.slice(0, items.length - max);
    for (const o of toDelete) {
      if (!o.Key) continue;
      await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: o.Key }));
    }
  }
}

