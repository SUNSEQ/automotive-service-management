const WINDOW_MS = 15 * 60_000;
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 20;

/** In-memory sliding window of failed login attempts, per email and per IP. */
export class LoginRateLimiter {
  private readonly byEmail = new Map<string, number[]>();
  private readonly byIp = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  isBlocked(email: string, ip: string): boolean {
    return (
      this.count(this.byEmail, email) >= MAX_PER_EMAIL || this.count(this.byIp, ip) >= MAX_PER_IP
    );
  }

  recordFailure(email: string, ip: string): void {
    const t = this.now();
    this.push(this.byEmail, email, t);
    this.push(this.byIp, ip, t);
  }

  /**
   * Checks the limits and, if allowed, counts this attempt up front (no awaits in between, so
   * concurrent requests cannot slip past). Call `refund` if the attempt succeeds.
   * Returns false when blocked.
   */
  reserve(email: string, ip: string): boolean {
    if (this.isBlocked(email, ip)) return false;
    this.recordFailure(email, ip);
    return true;
  }

  /** Undoes one `reserve` (successful login). */
  refund(email: string, ip: string): void {
    this.recent(this.byEmail, email).pop();
    this.recent(this.byIp, ip).pop();
  }

  /** Drops all state. Used by the test harness only. */
  clear(): void {
    this.byEmail.clear();
    this.byIp.clear();
  }

  reset(email: string): void {
    this.byEmail.delete(email);
  }

  private recent(map: Map<string, number[]>, key: string): number[] {
    const cutoff = this.now() - WINDOW_MS;
    const live = (map.get(key) ?? []).filter((t) => t > cutoff);
    if (live.length === 0) map.delete(key);
    else map.set(key, live);
    return live;
  }

  private count(map: Map<string, number[]>, key: string): number {
    return this.recent(map, key).length;
  }

  private push(map: Map<string, number[]>, key: string, t: number): void {
    const live = this.recent(map, key);
    live.push(t);
    map.set(key, live);
  }
}
