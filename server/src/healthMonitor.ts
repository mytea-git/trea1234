import { EventEmitter } from "node:events";
import { AgentService } from "./agent.js";
import { AuditLogger } from "./logger.js";
import { ProcessManager } from "./processManager.js";
import { R2Sync } from "./r2Sync.js";
import { OPENCLAW_HOME } from "./paths.js";

type HealthState = {
  openclaw: { ok: boolean; lastOkAt: string | null; lastErrorAt: string | null; message: string | null };
  openvscode: { ok: boolean };
  ttyd: { ok: boolean };
  r2?: { ok: boolean; message?: string };
  lastRepair: { at: string; action: string; ok: boolean; message?: string; level?: number } | null;
  protection: { enabled: boolean; reason?: string; since?: string } | null;
};

function nowIso() {
  return new Date().toISOString();
}

export class HealthMonitor extends EventEmitter {
  private pm: ProcessManager;
  private r2: R2Sync;
  private agent: AgentService;
  private audit: AuditLogger;
  private r2StatusProvider: () => { ok: boolean; message?: string } | null;

  private state: HealthState = {
    openclaw: { ok: false, lastOkAt: null, lastErrorAt: null, message: null },
    openvscode: { ok: false },
    ttyd: { ok: false },
    r2: undefined,
    lastRepair: null,
    protection: null
  };

  private failureStreak = 0;
  private okStreak = 0;
  private lastSnapshotAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private repairing = false;

  constructor(params: { pm: ProcessManager; r2: R2Sync; agent: AgentService; audit: AuditLogger; r2StatusProvider: () => { ok: boolean; message?: string } | null }) {
    super();
    this.pm = params.pm;
    this.r2 = params.r2;
    this.agent = params.agent;
    this.audit = params.audit;
    this.r2StatusProvider = params.r2StatusProvider;
  }

  snapshot() {
    const r2s = this.r2StatusProvider();
    return { ...this.state, r2: r2s ? r2s : this.r2.enabled() ? { ok: true } : undefined };
  }

  start() {
    if (this.timer) return;
    const tick = async () => {
      await this.checkOnce();
    };
    void tick();
    this.timer = setInterval(() => void tick(), 10_000);
  }

  private async checkOpenclawHealth() {
    const url = process.env.OPENCLAW_HEALTH_URL?.trim() || "http://127.0.0.1:18789/healthz";
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) throw new Error(`status ${res.status}`);
  }

  async checkOnce() {
    this.state.openvscode.ok = this.pm.openvscode.status().running;
    this.state.ttyd.ok = this.pm.ttyd.status().running;

    if (this.state.protection?.enabled) return;

    try {
      await this.checkOpenclawHealth();
      this.state.openclaw.ok = true;
      this.state.openclaw.lastOkAt = nowIso();
      this.state.openclaw.message = null;
      this.failureStreak = 0;
      this.okStreak += 1;

      if (this.okStreak >= 3 && this.r2.enabled()) {
        const now = Date.now();
        const since = this.lastSnapshotAt ? now - this.lastSnapshotAt : Infinity;
        if (since > 5 * 60 * 1000) {
          this.lastSnapshotAt = now;
          void this.r2
            .createSnapshot(OPENCLAW_HOME)
            .then((r) => (r as any).ok && this.audit.info("health.snapshot", "created", { key: (r as any).key }))
            .catch((e: any) => this.audit.warn("health.snapshot", e?.message || "failed"));
        }
      }

      this.emit("healthy");
    } catch (e: any) {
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

  private async repair() {
    this.repairing = true;
    try {
      await this.tryLevel1();
      if (this.state.openclaw.ok) return;

      await this.tryLevel2();
      if (this.state.openclaw.ok) return;

      await this.tryLevel3();
      if (this.state.openclaw.ok) return;

      await this.tryLevel4();
    } finally {
      this.repairing = false;
    }
  }

  private async tryLevel1() {
    this.state.lastRepair = { at: nowIso(), action: "restart-openclaw", ok: false, level: 1 };
    await this.audit.warn("health.repair", "L1 restart openclaw");
    await this.pm.restartOpenclaw();
    await new Promise((r) => setTimeout(r, 6_000));
    await this.checkOnce();
    this.state.lastRepair = { at: nowIso(), action: "restart-openclaw", ok: this.state.openclaw.ok, message: this.state.openclaw.ok ? "recovered" : "still unhealthy", level: 1 };
  }

  private async tryLevel2() {
    this.state.lastRepair = { at: nowIso(), action: "agent-repair", ok: false, level: 2 };
    await this.audit.warn("health.repair", "L2 unattended agent repair");
    const r = await this.agent.runUnattended(
      ["openclaw health check failed.", "Please diagnose and fix config issues under /root/.openclaw.", "After fixing, restart openclaw if needed and verify /healthz."].join("\n")
    );
    await this.audit.warn("health.repair.agent", r.ok ? "agent ok" : "agent failed", r.ok ? { textLen: r.text.length } : { error: r.message });
    await this.pm.restartOpenclaw();
    await new Promise((r2) => setTimeout(r2, 8_000));
    await this.checkOnce();
    this.state.lastRepair = { at: nowIso(), action: "agent-repair", ok: this.state.openclaw.ok, message: this.state.openclaw.ok ? "recovered" : "still unhealthy", level: 2 };
  }

  private async tryLevel3() {
    this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, level: 3 };
    if (!this.r2.enabled()) {
      this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, message: "r2 disabled", level: 3 };
      return;
    }
    await this.audit.warn("health.repair", "L3 restore R2 snapshot");
    const restored = await this.r2.restoreLatestSnapshot(OPENCLAW_HOME).catch((e: any) => ({ ok: false as const, message: e?.message || "restore failed" }));
    if (!(restored as any).ok) {
      this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, message: (restored as any).message || "no snapshot", level: 3 };
      return;
    }
    await this.audit.warn("health.repair.snapshot", "restored", { key: (restored as any).key });
    await this.pm.restartOpenclaw();
    await new Promise((r) => setTimeout(r, 8_000));
    await this.checkOnce();
    this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: this.state.openclaw.ok, message: this.state.openclaw.ok ? "recovered" : "still unhealthy", level: 3 };
  }

  private async tryLevel4() {
    await this.audit.error("health.repair", "L4 protection mode");
    this.state.protection = { enabled: true, reason: "openclaw still unhealthy after L1-L3", since: nowIso() };
    this.state.lastRepair = { at: nowIso(), action: "protection-mode", ok: false, message: "manual intervention required", level: 4 };
  }
}

