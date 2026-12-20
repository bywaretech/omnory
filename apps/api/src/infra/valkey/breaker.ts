const PAUSE_MS = 5_000;

/** After a failure, skip Valkey for a while so a hung server does not slow every call. */
export class Breaker {
  private retryAt = 0;

  async run<T>(call: () => Promise<T>): Promise<T> {
    if (performance.now() < this.retryAt) throw new Error('valkey paused');
    try {
      return await call();
    } catch (error) {
      this.retryAt = performance.now() + PAUSE_MS;
      throw error;
    }
  }
}
