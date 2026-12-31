/**
 * Tween / delay engine (v0.3.0 Step 1).
 *
 * Adapted from TLDraw-Present `src/animations/animator.ts` (MIT,
 * github.com/Mighty-Raindeer/TLDraw-Present): every tween()/delay() returns an
 * AnimationHandle that can be finished-immediately (skip) or cancelled
 * (slide exit). `done` never rejects. The clock/scheduler is injectable
 * (`AnimatorDriver`) so unit tests drive animations deterministically.
 *
 * Difference from tldraw Present: the frame loop races each requestAnimationFrame
 * against a 100ms timeout so hidden/occluded pages (fullscreen throttling) never
 * stall playback.
 */

export type EasingFn = (t: number) => number;

export interface AnimationHandle {
  readonly done: Promise<boolean>;
  /** Jump to the end state (final onUpdate(1)) and resolve now. */
  finish(): void;
  /** Stop without applying the end state. */
  cancel(): void;
}

export interface AnimatorDriver {
  now(): number;
  requestFrame(cb: (nowMs: number) => void): number;
  cancelFrame(handle: number): void;
  setTimeout(cb: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

function createDefaultDriver(): AnimatorDriver {
  const hasRaf = typeof requestAnimationFrame === "function";
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

  if (!hasRaf) {
    return {
      now,
      requestFrame: (cb) => setTimeout(() => cb(now()), 16) as unknown as number,
      cancelFrame: (handle) => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
      setTimeout: (cb, ms) => setTimeout(cb, ms),
      clearTimeout: (handle) => clearTimeout(handle),
    };
  }

  let nextHandle = 1;
  const frames = new Map<number, { rafId: number; timeoutId: ReturnType<typeof setTimeout> }>();
  return {
    now,
    requestFrame: (cb) => {
      const handle = nextHandle++;
      const fire = (nowMs: number) => {
        const entry = frames.get(handle);
        if (!entry) return;
        frames.delete(handle);
        cancelAnimationFrame(entry.rafId);
        clearTimeout(entry.timeoutId);
        cb(nowMs);
      };
      frames.set(handle, {
        rafId: requestAnimationFrame(fire),
        timeoutId: setTimeout(() => fire(now()), 100),
      });
      return handle;
    },
    cancelFrame: (handle) => {
      const entry = frames.get(handle);
      if (!entry) return;
      frames.delete(handle);
      cancelAnimationFrame(entry.rafId);
      clearTimeout(entry.timeoutId);
    },
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (handle) => clearTimeout(handle),
  };
}

export interface TweenOpts {
  durationMs: number;
  easing: EasingFn;
  /** Called with eased progress in [0, 1]. Guaranteed to be called with exactly 1 unless cancelled. */
  onUpdate(easedT: number): void;
}

export class Animator {
  private active = new Set<AnimationHandle>();

  constructor(private driver: AnimatorDriver = createDefaultDriver()) {}

  tween(opts: TweenOpts): AnimationHandle {
    const { durationMs, easing, onUpdate } = opts;
    let settled = false;
    let frame: number | null = null;
    let resolveDone!: (completed: boolean) => void;
    const done = new Promise<boolean>((resolve) => (resolveDone = resolve));

    const settle = (completed: boolean) => {
      if (settled) return;
      settled = true;
      if (frame !== null) this.driver.cancelFrame(frame);
      this.active.delete(handle);
      if (completed) onUpdate(1);
      resolveDone(completed);
    };

    const handle: AnimationHandle = {
      done,
      finish: () => settle(true),
      cancel: () => settle(false),
    };

    if (durationMs <= 0) {
      settle(true);
      return handle;
    }

    const start = this.driver.now();
    const loop = (nowMs: number) => {
      if (settled) return;
      const t = Math.min(1, (nowMs - start) / durationMs);
      if (t >= 1) {
        settle(true);
        return;
      }
      onUpdate(easing(t));
      frame = this.driver.requestFrame(loop);
    };
    this.active.add(handle);
    frame = this.driver.requestFrame(loop);
    return handle;
  }

  /** A cancellable delay. `finish()` fires it early (`done` resolves `true`). */
  delay(ms: number): AnimationHandle {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let resolveDone!: (completed: boolean) => void;
    const done = new Promise<boolean>((resolve) => (resolveDone = resolve));

    const settle = (completed: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== null) this.driver.clearTimeout(timer);
      this.active.delete(handle);
      resolveDone(completed);
    };

    const handle: AnimationHandle = {
      done,
      finish: () => settle(true),
      cancel: () => settle(false),
    };

    if (ms <= 0) {
      settle(true);
      return handle;
    }
    this.active.add(handle);
    timer = this.driver.setTimeout(() => settle(true), ms);
    return handle;
  }

  /** Cancel everything without applying end states (used when tearing down). */
  cancelAll(): void {
    for (const handle of [...this.active]) handle.cancel();
  }
}
