/**
 * Theme store (v0.3.6) — two-dimensional theme: skin × mode.
 *
 *   skin: "orange" (official Office accent2, default) | "glass" (material overlay)
 *   mode: "light" | "dark" | "system" | "time"   (default: time, 20:00–07:00 dark)
 *
 * Persistence goes to localStorage under `spower.theme.v1` — NEVER into
 * .ppjs (the document format does not know about themes).
 *
 * Behaviour modelled on next-themes (zero dependency, no second theme source):
 *  - prefers-color-scheme live listening for mode "system"
 *  - `color-scheme` via CSS (`:root { color-scheme: light }`, dark attr → dark)
 *  - no transition during mode switches (`data-sp-switch` on <html> for a frame)
 *  - localStorage persistence; in-memory fallback when storage is unavailable
 *
 * Time mode: a 30 s interval re-resolves the dark window and handles the
 * cross-midnight branch explicitly (start > end → [start, 24:00) ∪ [00:00, end)).
 */

export type Skin = "orange" | "glass";
export type ModePref = "light" | "dark" | "system" | "time";
export type ResolvedMode = "light" | "dark";

export interface ThemeState {
  skin: Skin;
  mode: ModePref;
  /** Dark-window start in local "HH:MM" (inclusive). */
  timeStart: string;
  /** Dark-window end in local "HH:MM" (exclusive). */
  timeEnd: string;
  /** Accessibility switch: force solid panels (no glass). */
  solidPanels: boolean;
}

export const THEME_STORAGE_KEY = "spower.theme.v1";
export const THEME_TICK_MS = 30_000;

export const DEFAULT_THEME: ThemeState = {
  skin: "orange",
  mode: "time",
  timeStart: "20:00",
  timeEnd: "07:00",
  solidPanels: false,
};

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ThemeHost {
  storage: ThemeStorage | null;
  doc: Document | null;
  now(): Date;
  systemDark(): boolean;
  watchSystemDark(cb: () => void): () => void;
  setInterval(fn: () => void, ms: number): number;
  clearInterval(id: number): void;
  nextFrame(cb: () => void): void;
  lowPower(): boolean;
  watchLowPower?(cb: (flag: boolean) => void): () => void;
}

/* -------------------------------- parsing -------------------------------- */

export function normalizeTime(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "HH:MM" → minutes since midnight (fallback when malformed). */
export function parseHM(value: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

/**
 * Is `nowMin` inside the dark window [start, end)?
 * Handles the cross-midnight branch explicitly; equal bounds = empty window.
 */
export function inDarkWindow(nowMin: number, startMin: number, endMin: number): boolean {
  if (startMin === endMin) return false;
  if (startMin < endMin) return nowMin >= startMin && nowMin < endMin;
  // cross-midnight: e.g. 20:00 → 07:00 covers [20:00, 24:00) ∪ [00:00, 07:00)
  return nowMin >= startMin || nowMin < endMin;
}

export interface ResolveInput {
  now: Date;
  timeStart: string;
  timeEnd: string;
  systemDark: boolean;
}

/** Resolve the four-way mode preference to the effective light/dark. */
export function resolveMode(pref: ModePref, input: ResolveInput): ResolvedMode {
  if (pref === "light") return "light";
  if (pref === "dark") return "dark";
  if (pref === "system") return input.systemDark ? "dark" : "light";
  const nowMin = input.now.getHours() * 60 + input.now.getMinutes();
  const start = parseHM(input.timeStart, parseHM(DEFAULT_THEME.timeStart, 20 * 60));
  const end = parseHM(input.timeEnd, parseHM(DEFAULT_THEME.timeEnd, 7 * 60));
  return inDarkWindow(nowMin, start, end) ? "dark" : "light";
}

/** Validate anything parsed from storage; unknown/invalid fields → defaults. */
export function sanitizeTheme(input: unknown): ThemeState {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const skin: Skin = raw.skin === "glass" ? "glass" : "orange";
  const mode: ModePref =
    raw.mode === "light" || raw.mode === "dark" || raw.mode === "system" || raw.mode === "time" ? raw.mode : DEFAULT_THEME.mode;
  return {
    skin,
    mode,
    timeStart: normalizeTime(raw.timeStart, DEFAULT_THEME.timeStart),
    timeEnd: normalizeTime(raw.timeEnd, DEFAULT_THEME.timeEnd),
    solidPanels: raw.solidPanels === true,
  };
}

export function parseStoredTheme(raw: string | null): ThemeState {
  if (!raw) return { ...DEFAULT_THEME };
  try {
    return sanitizeTheme(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_THEME };
  }
}

export function serializeTheme(state: ThemeState): string {
  return JSON.stringify({
    skin: state.skin,
    mode: state.mode,
    timeStart: state.timeStart,
    timeEnd: state.timeEnd,
    solidPanels: state.solidPanels === true,
  });
}

/** Write data attributes on <html> (all CSS hangs off these three). */
export function applyThemeAttrs(doc: Document, state: ThemeState, resolved: ResolvedMode): void {
  const el = doc.documentElement;
  el.setAttribute("data-sp-skin", state.skin);
  el.setAttribute("data-sp-mode", resolved);
  if (state.solidPanels) el.setAttribute("data-sp-solid", "1");
  else el.removeAttribute("data-sp-solid");
}

/* ------------------------------ low power -------------------------------- */

/** Cheap synchronous low-spec check (cores / deviceMemory). */
export function detectLowPowerSync(nav: { hardwareConcurrency?: number; deviceMemory?: number } | null | undefined): boolean {
  if (!nav) return false;
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 8;
  if (cores <= 2) return true;
  const mem = nav.deviceMemory;
  if (typeof mem === "number" && mem <= 2) return true;
  return false;
}

/* --------------------------------- store --------------------------------- */

export class ThemeStore {
  readonly host: ThemeHost;
  private state: ThemeState;
  private resolved: ResolvedMode;
  private listeners = new Set<() => void>();
  private timer: number | null = null;
  private unwatchSystem: (() => void) | null = null;
  private unwatchLowPower: (() => void) | null = null;
  private started = false;
  private appliedKey = "";
  private lowPowerFlag = false;

  constructor(host: Partial<ThemeHost> = {}, initial?: Partial<ThemeState>) {
    const fullHost = { ...createNodeFallbackHost(), ...host } as ThemeHost;
    this.host = fullHost;
    const stored = fullHost.storage ? parseStoredTheme(fullHost.storage.getItem(THEME_STORAGE_KEY)) : { ...DEFAULT_THEME };
    this.state = sanitizeTheme({ ...stored, ...(initial ?? {}) });
    this.resolved = this.computeResolved();
  }

  private computeResolved(): ResolvedMode {
    return resolveMode(this.state.mode, {
      now: this.host.now(),
      timeStart: this.state.timeStart,
      timeEnd: this.state.timeEnd,
      systemDark: this.host.systemDark(),
    });
  }

  private keyOf(): string {
    return `${this.state.skin}|${this.resolved}|${this.state.solidPanels ? "1" : "0"}`;
  }

  getState = (): ThemeState => this.state;
  getResolvedMode = (): ResolvedMode => this.resolved;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** Apply current state to the document, optionally guarding against transitions. */
  private apply(withSwitchGuard: boolean): void {
    const nextResolved = this.computeResolved();
    const changed = this.keyOf() !== this.appliedKey;
    this.resolved = nextResolved;
    const doc = this.host.doc;
    if (!doc) {
      this.appliedKey = `${this.state.skin}|${this.resolved}|${this.state.solidPanels ? "1" : "0"}`;
      return;
    }
    const nextKey = `${this.state.skin}|${this.resolved}|${this.state.solidPanels ? "1" : "0"}`;
    if (withSwitchGuard && changed) {
      const el = doc.documentElement;
      el.setAttribute("data-sp-switch", "");
      applyThemeAttrs(doc, this.state, this.resolved);
      this.host.nextFrame(() => el.removeAttribute("data-sp-switch"));
    } else {
      applyThemeAttrs(doc, this.state, this.resolved);
    }
    this.appliedKey = nextKey;
  }

  /** Re-resolve and apply (called by the 30 s timer / media query listener). */
  refresh(withSwitchGuard = false): void {
    const before = this.keyOf();
    this.apply(withSwitchGuard);
    if (this.keyOf() !== before) this.emit();
  }

  /** Update one or more settings — saves and applies immediately (no save button). */
  set(patch: Partial<ThemeState>): void {
    const next = sanitizeTheme({ ...this.state, ...patch });
    const same = serializeTheme(next) === serializeTheme(this.state);
    if (same) return;
    this.state = next;
    try {
      this.host.storage?.setItem(THEME_STORAGE_KEY, serializeTheme(next));
    } catch {
      /* storage unavailable/quota → in-memory state still applies */
    }
    this.apply(true);
    this.syncWatchers();
    this.emit();
  }

  private syncWatchers(): void {
    if (this.timer !== null) {
      this.host.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.unwatchSystem) {
      this.unwatchSystem();
      this.unwatchSystem = null;
    }
    if (!this.started) return;
    if (this.state.mode === "time") {
      this.timer = this.host.setInterval(() => this.refresh(false), THEME_TICK_MS);
    }
    if (this.state.mode === "system") {
      this.unwatchSystem = this.host.watchSystemDark(() => this.refresh(false));
    }
  }

  applyLowPower(flag: boolean): void {
    this.lowPowerFlag = flag;
    const doc = this.host.doc;
    if (!doc) return;
    if (flag) doc.documentElement.setAttribute("data-sp-lowpower", "1");
    else doc.documentElement.removeAttribute("data-sp-lowpower");
  }

  isLowPower(): boolean {
    return this.lowPowerFlag;
  }

  /** Attach timers/listeners; applies stored state to <html> immediately. */
  start(): void {
    if (this.started) return;
    if (this.unwatchLowPower) {
      this.unwatchLowPower();
      this.unwatchLowPower = null;
    }
    // If storage existed, the head script already set the same attributes, so
    // this is a no-op visually; without storage the time-based default (or
    // night window) decides here — the switch guard keeps that repaint clean.
    this.apply(true);
    this.started = true;
    this.syncWatchers();
    this.applyLowPower(this.host.lowPower());
    if (this.host.watchLowPower) {
      this.unwatchLowPower = this.host.watchLowPower((flag) => this.applyLowPower(flag));
    }
  }

  /** Detach timers/listeners (attributes stay as-is). */
  stop(): void {
    this.started = false;
    this.syncWatchers();
    if (this.unwatchLowPower) {
      this.unwatchLowPower();
      this.unwatchLowPower = null;
    }
  }
}

/* ------------------------------ browser host ----------------------------- */

function createNodeFallbackHost(): ThemeHost {
  return {
    storage: null,
    doc: null,
    now: () => new Date(),
    systemDark: () => false,
    watchSystemDark: () => () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    nextFrame: (cb) => cb(),
    lowPower: () => false,
  };
}

export function createBrowserThemeHost(): ThemeHost {
  let storage: ThemeStorage | null = null;
  try {
    const ls = window.localStorage;
    const probe = "__spower_theme_probe__";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    storage = ls;
  } catch {
    storage = null;
  }
  return {
    storage,
    doc: typeof document !== "undefined" ? document : null,
    now: () => new Date(),
    systemDark: () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : false),
    watchSystemDark: (cb) => {
      if (typeof matchMedia !== "function") return () => {};
      const mq = matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id),
    nextFrame: (cb) => {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => cb());
      else setTimeout(cb, 0);
    },
    lowPower: () =>
      detectLowPowerSync(
        typeof navigator !== "undefined"
          ? (navigator as unknown as { hardwareConcurrency?: number; deviceMemory?: number })
          : null,
      ),
    watchLowPower: (cb) => {
      if (typeof navigator === "undefined") return () => {};
      const nav = navigator as unknown as {
        getBattery?: () => Promise<{
          charging: boolean;
          level: number;
          addEventListener?: (type: string, fn: () => void) => void;
        }>;
      };
      if (typeof nav.getBattery !== "function") return () => {};
      let cancelled = false;
      let battery: { charging: boolean; level: number } | null = null;
      const evalFlag = () => {
        if (battery) cb(!battery.charging && battery.level <= 0.2);
      };
      nav
        .getBattery()
        .then((b) => {
          if (cancelled) return;
          battery = b;
          evalFlag();
          b.addEventListener?.("levelchange", evalFlag);
          b.addEventListener?.("chargingchange", evalFlag);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    },
  };
}

let singleton: ThemeStore | null = null;

/** Browser singleton (lazy). Call only from the browser. */
export function getThemeStore(): ThemeStore {
  if (!singleton) singleton = new ThemeStore(createBrowserThemeHost());
  return singleton;
}
