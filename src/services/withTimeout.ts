/**
 * A promise that answers in time, or rejects.
 *
 * A native call (Play Services, APNs, the HTTP bridge) can stay without an
 * answer for minutes on a poor network, and the screen that awaits it stays
 * stuck with it. The work itself is not cancelled: it goes on in the
 * background, only the wait is bounded.
 */
export class TimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`${what}: no answer after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

export function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(what, ms)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
