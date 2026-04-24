import crypto from "node:crypto";

export type LogLevel = "info" | "warn" | "error";

export type AuditEvent = {
  at: string;
  level: LogLevel;
  action: string;
  message?: string;
  data?: Record<string, any>;
};

function nowIso() {
  return new Date().toISOString();
}

export class AuditLogger {
  private buf: AuditEvent[] = [];
  private max: number;
  private writeRemote?: (key: string, content: Buffer) => Promise<void>;

  constructor(params?: { max?: number; writeRemote?: (key: string, content: Buffer) => Promise<void> }) {
    this.max = params?.max ?? 500;
    this.writeRemote = params?.writeRemote;
  }

  recent(limit: number = 200) {
    return this.buf.slice(-limit);
  }

  private push(evt: AuditEvent) {
    this.buf.push(evt);
    if (this.buf.length > this.max) this.buf.splice(0, this.buf.length - this.max);
  }

  async log(level: LogLevel, action: string, message?: string, data?: Record<string, any>) {
    const evt: AuditEvent = { at: nowIso(), level, action, message, data };
    this.push(evt);
    const line = `[${evt.at}] [${level}] ${action}${message ? `: ${message}` : ""}`;
    if (level === "error") process.stderr.write(line + "\n");
    else process.stdout.write(line + "\n");

    if (this.writeRemote) {
      const id = crypto.randomBytes(8).toString("hex");
      const key = `${evt.at.replaceAll(":", "-")}-${action}-${id}.json`.replaceAll(/[^a-zA-Z0-9._-]/g, "_");
      await this.writeRemote(key, Buffer.from(JSON.stringify(evt), "utf-8")).catch(() => {});
    }
  }

  info(action: string, message?: string, data?: Record<string, any>) {
    return this.log("info", action, message, data);
  }
  warn(action: string, message?: string, data?: Record<string, any>) {
    return this.log("warn", action, message, data);
  }
  error(action: string, message?: string, data?: Record<string, any>) {
    return this.log("error", action, message, data);
  }
}

