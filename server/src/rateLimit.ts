type Bucket = { resetAt: number; count: number };

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  private windowMs: number;
  private max: number;

  constructor(params: { windowMs: number; max: number }) {
    this.windowMs = params.windowMs;
    this.max = params.max;
  }

  hit(key: string) {
    const now = Date.now();
    const b = this.buckets.get(key);
    if (!b || now >= b.resetAt) {
      const next = { resetAt: now + this.windowMs, count: 1 };
      this.buckets.set(key, next);
      return { ok: true, remaining: this.max - 1, resetAt: next.resetAt };
    }
    b.count += 1;
    if (b.count > this.max) return { ok: false, remaining: 0, resetAt: b.resetAt };
    return { ok: true, remaining: Math.max(0, this.max - b.count), resetAt: b.resetAt };
  }
}

