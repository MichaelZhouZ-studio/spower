// Desktop-only adapter. Loaded via dynamic import only when Tauri IPC is present,
// so a plain browser dev server / .ppjs.html build never executes Tauri modules.
import type {
  EmbeddedFont,
  FileSaveResult,
  FontInfo,
  RecentEntry,
  ShellCapabilities,
  ShellPort,
} from "./port";

const PPJS_FILTER = [{ name: "SPower .ppjs", extensions: ["ppjs"] }];

export function createDesktopPort(): ShellPort {
  return {
    async getCapabilities(): Promise<ShellCapabilities> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<ShellCapabilities>("spower_capabilities");
    },
    async takeStartupFile() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string | null>("spower_take_startup_file");
    },
    async readFile(path) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string>("spower_read_file", { path });
    },
    async atomicWrite(path, content): Promise<FileSaveResult> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<FileSaveResult>("spower_atomic_write", { path, content });
    },
    async pickOpenFile() {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const res = await open({ multiple: false, filters: PPJS_FILTER });
      return typeof res === "string" ? res : null;
    },
    async pickSavePath(defaultName) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      return save({ defaultPath: defaultName, filters: PPJS_FILTER });
    },
    async recentList() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<RecentEntry[]>("spower_recent_list");
    },
    async pushRecent(path, title) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("spower_push_recent", { path, title });
    },
    async saveDraft(content) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("spower_save_draft", { content });
    },
    async loadDraft() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string | null>("spower_load_draft");
    },
    async clearDraft() {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("spower_clear_draft");
    },
    async snapshotBeforeSave(path, oldContent) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string | null>("spower_snapshot_before_save", { path, oldContent });
    },
    async confirmClose() {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("spower_confirm_close");
    },
    onOpenFile(cb) {
      let disposed = false;
      let un: (() => void) | undefined;
      void import("@tauri-apps/api/event").then(({ listen }) =>
        listen<string>("spower://open-file", (ev) => { if (!disposed) cb(ev.payload); })
          .then((fn) => { if (disposed) fn(); else un = fn; })
      );
      return () => { disposed = true; un?.(); };
    },
    onCloseRequest(cb) {
      let disposed = false;
      let un: (() => void) | undefined;
      void import("@tauri-apps/api/event").then(({ listen }) =>
        listen("spower://close-request", () => { if (!disposed) cb(); })
          .then((fn) => { if (disposed) fn(); else un = fn; })
      );
      return () => { disposed = true; un?.(); };
    },
    async listFonts() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<FontInfo[]>("spower_list_fonts");
    },
    async listEmbeddedFonts() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<EmbeddedFont[]>("spower_list_embedded_fonts");
    },
    async readFontB64(path) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string>("spower_read_font_b64", { path });
    },
    async pickFontFile() {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const res = await open({ multiple: false, filters: [{ name: "Font", extensions: ["ttf", "otf"] }] });
      return typeof res === "string" ? res : null;
    },
    async importFont(path): Promise<EmbeddedFont> {
      const { invoke } = await import("@tauri-apps/api/core");
      const b64 = await invoke<string>("spower_read_font_b64", { path });
      const family = path.split(/[\\/]/).pop()!.replace(/\.(ttf|otf|ttc)$/i, "");
      return invoke<EmbeddedFont>("spower_save_embedded_font", { family, b64 });
    },
  };
}
