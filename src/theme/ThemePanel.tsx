/**
 * Theme settings popover (v0.3.6 Step 3).
 *
 * Entry: "外观" button next to the version label in the top bar.
 * Controls: skin (2) × mode (4) + follow-time window + solid-panel a11y
 * switch + live current-state line. Every change is saved and applied
 * immediately (no Save button) — the preference lives in localStorage only
 * and NEVER enters the .ppjs document.
 */

import { useSyncExternalStore } from "react";
import type { ModePref, ResolvedMode, Skin, ThemeState, ThemeStore } from "./themeStore";

const SKIN_LABEL: Record<Skin, string> = {
  orange: "PowerPoint 橙",
  glass: "液态玻璃",
};

const MODE_LABEL: Record<ModePref, string> = {
  light: "浅色",
  dark: "深色",
  system: "跟随系统",
  time: "跟随时间",
};

const SKIN_ORDER: Skin[] = ["orange", "glass"];
const MODE_ORDER: ModePref[] = ["light", "dark", "system", "time"];

export function useTheme(store: ThemeStore): { state: ThemeState; resolved: ResolvedMode } {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const resolved = useSyncExternalStore(store.subscribe, store.getResolvedMode, store.getResolvedMode);
  return { state, resolved };
}

export function ThemePanel({ store, onClose }: { store: ThemeStore; onClose: () => void }) {
  const { state, resolved } = useTheme(store);
  const effectiveMode = state.mode === "time" ? `${MODE_LABEL.time} ${state.timeStart}–${state.timeEnd}` : MODE_LABEL[state.mode];
  const solidOn = state.solidPanels || store.isLowPower();

  return (
    <div className="sp-theme-popover sp-ui sp-glass" role="dialog" aria-label="外观设置">
      <button className="sp-theme-close" onClick={onClose} aria-label="关闭外观设置" title="关闭">×</button>
      <h4 className="sp-theme-title">外观设置</h4>

      <div className="sp-theme-row" role="radiogroup" aria-label="皮肤">
        <span className="sp-theme-label">皮肤</span>
        <span className="sp-theme-seg">
          {SKIN_ORDER.map((skin) => (
            <label key={skin}>
              <input
                type="radio"
                name="sp-theme-skin"
                checked={state.skin === skin}
                onChange={() => store.set({ skin })}
              />
              {SKIN_LABEL[skin]}
            </label>
          ))}
        </span>
      </div>

      <div className="sp-theme-row" role="radiogroup" aria-label="模式">
        <span className="sp-theme-label">模式</span>
        <span className="sp-theme-seg">
          {MODE_ORDER.map((mode) => (
            <label key={mode}>
              <input
                type="radio"
                name="sp-theme-mode"
                checked={state.mode === mode}
                onChange={() => store.set({ mode })}
              />
              {MODE_LABEL[mode]}
            </label>
          ))}
        </span>
      </div>

      <div className="sp-theme-row">
        <span className="sp-theme-label">深色时段</span>
        <label>
          <input
            type="time"
            aria-label="深色开始时间"
            value={state.timeStart}
            onChange={(e) => store.set({ timeStart: e.target.value })}
          />
        </label>
        <span>至</span>
        <label>
          <input
            type="time"
            aria-label="深色结束时间"
            value={state.timeEnd}
            onChange={(e) => store.set({ timeEnd: e.target.value })}
          />
        </label>
      </div>

      <div className="sp-theme-row">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <input
            type="checkbox"
            checked={state.solidPanels}
            onChange={(e) => store.set({ solidPanels: e.target.checked })}
          />
          实色面板（无障碍：关闭玻璃材质）
        </label>
      </div>

      <p className="sp-theme-state" aria-live="polite">
        当前：<strong>{SKIN_LABEL[state.skin]} · {resolved === "dark" ? "深色" : "浅色"}</strong>
        {" "}（{effectiveMode}）{solidOn ? " · 已回退实色面板" : ""}
      </p>
    </div>
  );
}
