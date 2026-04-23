import { EventEmitter } from "node:events";
import { ProcessManager } from "./processManager.js";
import { R2Sync } from "./r2Sync.js";
import { OPENCLAW_HOME } from "./paths.js";

type HealthState = {
  openclaw: { ok: boolean; lastOkAt: string | null; lastErrorAt: string | null; message: string | null };
  openvscode: { ok: boolean };
  ttyd: { ok: boolean };
  lastRepair: { at: string; action: string; ok: boolean; message?: string } | null;
};

function nowIso() {
  return new Date().toISOString();
}

export class HealthMonitor extends EventEmitter {
  private pm: ProcessManager;
  private r2: R2Sync;
  private state: HealthState = {
    openclaw: { ok: false, lastOkAt: null, lastErrorAt: null, message: null },
    openvscode: { ok: false },
    ttyd: { ok: false },
    lastRepair: null
  };
  private failureStreak = 0;
  private okStreak = 0;
  private lastSnapshotAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private repairing = false;

  constructor(pm: ProcessManager, r2: R2Sync) {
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
    this.timer = setInterval(() => void tick(), 10_000);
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
        if (since > 5 * 60 * 1000) {
          this.lastSnapshotAt = now;
          void this.r2.createSnapshot(OPENCLAW_HOME).catch(() => {});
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
      this.state.lastRepair = { at: nowIso(), action: "restart-openclaw", ok: false };
      await this.pm.restartOpenclaw();
      await new Promise((r) => setTimeout(r, 5_000));
      await this.checkOnce();
      if (!this.state.openclaw.ok) {
        this.state.lastRepair = { at: nowIso(), action: "restore-snapshot", ok: false, message: "still unhealthy" };
        const restored = await this.r2.restoreLatestSnapshot(OPENCLAW_HOME).catch(() => ({ ok: false as const }));
        if ((restored as any).ok) {
          await this.pm.restartOpenclaw();
          await new Promise((r) => setTimeout(r, 6_000));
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
}
