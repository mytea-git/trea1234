import { useEffect, useState } from "react";
import { apiJson } from "../api";

export type HealthData = {
  data: {
    openclaw: { ok: boolean; lastOkAt: string | null; lastErrorAt: string | null; message: string | null };
    openvscode: { ok: boolean };
    ttyd: { ok: boolean };
    lastRepair: { at: string; action: string; ok: boolean; message?: string } | null;
  };
};

export function useHealth(pollMs: number = 10_000) {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const tick = async () => {
      try {
        const r = await apiJson<any>("/api/health");
        if (!mounted) return;
        setHealth(r);
        setError(null);
      } catch (e: any) {
        if (!mounted) return;
        setError(e?.message || "failed");
      }
    };
    void tick();
    const t = setInterval(() => void tick(), pollMs);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, [pollMs]);

  return { health, error };
}

