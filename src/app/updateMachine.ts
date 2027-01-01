// v0.5.0 desktop updater state machine (pure TS, zero Tauri/DOM imports).
// idle → checking → up-to-date / available → downloading → ready-to-restart → error

import type { UpdateInfo, UpdateProgress, UpdateState } from "../shell/port";

export const POLL_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const UPDATER_PREF_KEY = "spower.updater.v1";

export interface UpdateMachineState {
  status: UpdateState;
  info?: UpdateInfo;
  progress?: UpdateProgress;
  error?: string;
  checkedAt?: number;
}

export type UpdateEvent =
  | { type: "CHECK_START" }
  | { type: "UP_TO_DATE" }
  | { type: "AVAILABLE"; info: UpdateInfo }
  | { type: "DOWNLOAD_START"; contentLength?: number }
  | { type: "PROGRESS"; chunkLength: number }
  | { type: "READY" }
  | { type: "ERROR"; message: string }
  | { type: "RESET" };

export const INITIAL_UPDATE_STATE: UpdateMachineState = { status: "idle" };

export function reduceUpdate(prev: UpdateMachineState, ev: UpdateEvent): UpdateMachineState {
  switch (ev.type) {
    case "CHECK_START":
      return { status: "checking", error: undefined };
    case "UP_TO_DATE":
      return { status: "up-to-date", checkedAt: Date.now(), error: undefined };
    case "AVAILABLE":
      return { status: "available", info: ev.info, checkedAt: Date.now(), error: undefined };
    case "DOWNLOAD_START":
      return { ...prev, status: "downloading", progress: { downloaded: 0, contentLength: ev.contentLength } };
    case "PROGRESS": {
      const downloaded = (prev.progress?.downloaded ?? 0) + ev.chunkLength;
      return { ...prev, status: "downloading", progress: { downloaded, contentLength: prev.progress?.contentLength } };
    }
    case "READY":
      return { ...prev, status: "ready-to-restart", error: undefined };
    case "ERROR":
      return { ...prev, status: "error", error: ev.message };
    case "RESET":
      return INITIAL_UPDATE_STATE;
  }
}

/** Friendly, non-leaking update messages. 404 on the first release is not a bug. */
export function friendlyUpdateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "unknown error");
  if (raw.includes("404") || /not found/i.test(raw)) {
    return "尚无已发布的更新清单（首版未发布 latest.json 属正常），请手动下载安装包";
  }
  if (raw.includes("offline") || raw.includes("网络") || /failed to (fetch|request|connect)/i.test(raw)) {
    return "离线或更新服务暂不可达，可稍后重试";
  }
  if (/signature|sig|verif/i.test(raw)) {
    return "更新包签名校验失败，已拒绝安装";
  }
  return "更新检查失败，可稍后重试";
}

export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
