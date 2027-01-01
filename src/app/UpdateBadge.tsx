// v0.5.0 titlebar update badge + six-state updater controller.
// Bare GET static manifest only; never sends identifiers, document or user info.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ShellCapabilities, ShellPort } from "../shell/port";
import {
  friendlyUpdateError,
  isOffline,
  POLL_INTERVAL_MS,
  reduceUpdate,
  INITIAL_UPDATE_STATE,
  type UpdateEvent,
  type UpdateMachineState,
} from "./updateMachine";

export interface UpdateBadgeApi {
  dispatch: (ev: UpdateEvent) => void;
  getState: () => UpdateMachineState;
  check: () => Promise<void>;
}

declare global {
  interface Window {
    __SPOWER_UPDATE__?: UpdateBadgeApi;
  }
}

const BADGE_LABEL: Record<UpdateMachineState["status"], string> = {
  idle: "↑ 检查更新",
  checking: "检查中…",
  "up-to-date": "已是最新",
  available: "↑ 有新版本",
  downloading: "下载中…",
  "ready-to-restart": "重启生效",
  error: "更新异常",
};

export function UpdateBadge({ caps, port, onStatus }: {
  caps: ShellCapabilities;
  port: ShellPort;
  onStatus?: (s: string) => void;
}) {
  const [state, dispatch] = useReducerLike();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(() => {
    try {
      const raw = localStorage.getItem("spower.updater.v1");
      return raw ? JSON.parse(raw).enabled !== false : true;
    } catch { return true; }
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const busyRef = useRef(false);

  const check = useCallback(async (manual = false) => {
    if (!caps.desktop || !caps.updaterEnabled) return;
    if (isOffline()) {
      dispatch({ type: "ERROR", message: "离线模式：已硬阻断更新检查（不会联网）" });
      onStatus?.("离线模式：更新检查已硬阻断");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    dispatch({ type: "CHECK_START" });
    try {
      const info = await port.checkUpdate(); // null = up-to-date, not an error
      if (info) {
        dispatch({ type: "AVAILABLE", info });
        onStatus?.(`发现新版本 v${info.version}`);
      } else {
        dispatch({ type: "UP_TO_DATE" });
        if (manual) onStatus?.("已是最新版本");
      }
    } catch (e) {
      const msg = friendlyUpdateError(e);
      dispatch({ type: "ERROR", message: msg });
      onStatus?.(msg);
    } finally {
      busyRef.current = false;
    }
  }, [caps.desktop, caps.updaterEnabled, port, dispatch, onStatus]);

  const install = useCallback(async () => {
    if (isOffline()) {
      dispatch({ type: "ERROR", message: "离线模式：已硬阻断更新下载" });
      return;
    }
    try {
      dispatch({ type: "DOWNLOAD_START" });
      await port.installUpdate((p) => dispatch({ type: "PROGRESS", chunkLength: p.chunkLength ?? 0 }));
      dispatch({ type: "READY" });
      onStatus?.("更新已安装，重启生效");
    } catch (e) {
      const msg = friendlyUpdateError(e);
      dispatch({ type: "ERROR", message: msg });
      onStatus?.(msg);
    }
  }, [port, dispatch, onStatus]);

  // Mount check + 6-hour poll + offline hard block + evidence API.
  useEffect(() => {
    window.__SPOWER_UPDATE__ = {
      dispatch,
      getState: () => stateRef.current,
      check: () => check(true),
    };
    if (!caps.desktop) return;
    if (!caps.updaterEnabled || !enabled) return;
    void check();
    const timer = window.setInterval(() => void check(), POLL_INTERVAL_MS);
    const onOffline = () => dispatch({ type: "ERROR", message: "离线模式：已硬阻断更新检查" });
    window.addEventListener("offline", onOffline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("offline", onOffline);
    };
  }, [caps.desktop, caps.updaterEnabled, enabled, check, dispatch]);

  const toggle = (v: boolean) => {
    setEnabled(v);
    try { localStorage.setItem("spower.updater.v1", JSON.stringify({ enabled: v })); } catch { /* ignore */ }
    if (!v) dispatch({ type: "RESET" });
  };

  const pct = state.progress?.contentLength
    ? Math.min(100, Math.round((state.progress.downloaded / state.progress.contentLength) * 100))
    : null;

  return (
    <span className="sp-update-anchor" style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4 }}>
      {caps.updaterEnabled ? (
        <>
          <button
            type="button"
            className="sp-update-badge"
            data-state={state.status}
            aria-label={`更新状态：${BADGE_LABEL[state.status]}`}
            onClick={() => setOpen((o) => !o)}
          >
            {BADGE_LABEL[state.status]}
          </button>
          {open && (
            <div className="sp-update-panel" role="dialog" aria-label="软件更新">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <strong>软件本体更新</strong>
                <label style={{ fontSize: 11 }}>
                  <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} /> 自动检查
                </label>
              </div>
              <div style={{ color: "var(--sp-text-muted)", marginBottom: 8 }}>
                仅读取静态更新清单，不上传文档或用户信息；版本只升不降。
              </div>
              {state.info && <div>新版本：v{state.info.version}{state.info.date ? `（${state.info.date}）` : ""}</div>}
              {state.status === "downloading" && (
                <div>已下载 {state.progress?.downloaded ?? 0} 字节{pct !== null ? ` · ${pct}%` : ""}</div>
              )}
              {state.status === "error" && <div style={{ color: "var(--sp-accent)" }}>{state.error}</div>}
              <div className="sp-modal-actions" style={{ marginTop: 10 }}>
                {(state.status === "idle" || state.status === "up-to-date" || state.status === "error") && (
                  <button type="button" onClick={() => void check(true)}>检查更新</button>
                )}
                {state.status === "available" && <button type="button" onClick={() => void install()}>下载并安装</button>}
                {state.status === "ready-to-restart" && (
                  <button type="button" onClick={() => void port.relaunch()}>立即重启</button>
                )}
                <button type="button" onClick={() => setOpen(false)}>关闭</button>
              </div>
            </div>
          )}
        </>
      ) : (
        <a
          className="sp-update-badge"
          href={caps.releasesUrl}
          target="_blank"
          rel="noreferrer"
          title="便携版不注册自动更新，点击打开 Releases 手动下载"
        >
          便携版 · Releases ↗
        </a>
      )}
    </span>
  );
}

function useReducerLike(): [UpdateMachineState, (ev: UpdateEvent) => void] {
  const [state, setState] = useState<UpdateMachineState>(INITIAL_UPDATE_STATE);
  const dispatch = useCallback((ev: UpdateEvent) => setState((prev) => reduceUpdate(prev, ev)), []);
  return [state, dispatch];
}
