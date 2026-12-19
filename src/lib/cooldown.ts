import { COOLDOWN_MAP_MAX_ENTRIES } from "./types.ts";

export interface CooldownCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export class BoundedCooldownLimiter {
  private readonly entries = new Map<string, number>();
  private readonly maxEntries: number;

  constructor(maxEntries = COOLDOWN_MAP_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get size(): number {
    return this.entries.size;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, expiresAt] of this.entries) {
      if (expiresAt <= nowMs) {
        this.entries.delete(key);
      }
    }
  }

  check(key: string, cooldownSeconds: number, nowMs = Date.now()): CooldownCheckResult {
    if (cooldownSeconds <= 0) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    this.pruneExpired(nowMs);
    const expiresAt = this.entries.get(key);
    if (expiresAt !== undefined && expiresAt > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - nowMs) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  record(key: string, cooldownSeconds: number, nowMs = Date.now()): void {
    if (cooldownSeconds <= 0) return;
    this.pruneExpired(nowMs);
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, nowMs + cooldownSeconds * 1000);
  }

  clear(): void {
    this.entries.clear();
  }
}
