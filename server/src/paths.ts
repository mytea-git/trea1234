import path from "node:path";

export const OPENCLAW_HOME = process.env.OPENCLAW_HOME?.trim() || "/root/.openclaw";
export const OPENCLAW_WORKSPACE_DIR = path.join(OPENCLAW_HOME, "workspace");
export const OPENCLAW_LOG_DIR = path.join(OPENCLAW_HOME, "logs");

export function assertRelativePathWithin(baseDir: string, relPath: string) {
  if (!relPath || typeof relPath !== "string") throw new Error("Invalid path");
  if (relPath.includes("\0")) throw new Error("Invalid path");
  const resolved = path.resolve(baseDir, relPath);
  const base = path.resolve(baseDir);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) throw new Error("Path out of scope");
  return resolved;
}

