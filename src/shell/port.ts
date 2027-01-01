// Narrow capability port. Pure TypeScript, zero Tauri imports.
// The TS kernel (model/validate/canon/diff/anim/adapter/export) never imports this
// file's desktop implementation; capabilities are injected at the app boundary.

export interface ShellCapabilities {
  desktop: boolean;
  portable: boolean;
  updaterEnabled: boolean;
  version: string;
  releasesUrl: string;
}

export interface FontInfo {
  family: string;
  file: string;
  bytesLen: number;
}

export interface EmbeddedFont {
  family: string;
  mime: string;
  dataUri: string;
}

export interface RecentEntry {
  path: string;
  title: string;
  savedAt: number;
}

export interface FileSaveResult {
  bytes: number;
  readBackEqual: boolean;
  path: string;
}

export type UpdateState =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "ready-to-restart"
  | "error";

export interface UpdateInfo {
  version: string;
  date?: string;
  body?: string;
}

export interface UpdateProgress {
  downloaded: number;
  chunkLength?: number;
  contentLength?: number;
}

export interface ShellPort {
  getCapabilities(): Promise<ShellCapabilities>;

  // File lifecycle (desktop only; no-op / null on plain Web)
  takeStartupFile(): Promise<string | null>;
  readFile(path: string): Promise<string>;
  atomicWrite(path: string, content: string): Promise<FileSaveResult>;
  pickOpenFile(): Promise<string | null>;
  pickSavePath(defaultName: string): Promise<string | null>;
  recentList(): Promise<RecentEntry[]>;
  pushRecent(path: string, title: string): Promise<void>;
  saveDraft(content: string): Promise<void>;
  loadDraft(): Promise<string | null>;
  clearDraft(): Promise<void>;
  snapshotBeforeSave(path: string, oldContent: string): Promise<string | null>;
  confirmClose(): Promise<void>;
  onOpenFile(cb: (path: string) => void): () => void;
  onCloseRequest(cb: () => void): () => void;

  // Fonts: enumerate real installed fonts; embedding is an explicit user action
  listFonts(): Promise<FontInfo[]>;
  listEmbeddedFonts(): Promise<EmbeddedFont[]>;
  readFontB64(path: string): Promise<string>;
  pickFontFile(): Promise<string | null>;
  importFont(path: string): Promise<EmbeddedFont>;

  // Updater (desktop channel; no-op / null on plain Web)
  checkUpdate(): Promise<UpdateInfo | null>;
  installUpdate(onProgress?: (p: UpdateProgress) => void): Promise<void>;
  relaunch(): Promise<void>;
}

export const WEB_CAPABILITIES: ShellCapabilities = {
  desktop: false,
  portable: false,
  updaterEnabled: false,
  version: "0.5.0",
  releasesUrl: "https://github.com/MichaelZhouZ-studio/spower/releases",
};

const noop = () => {};

export const webShellPort: ShellPort = {
  async getCapabilities() {
    return WEB_CAPABILITIES;
  },
  async takeStartupFile() { return null; },
  async readFile() { throw new Error("native file read requires desktop shell"); },
  async atomicWrite() { throw new Error("native atomic write requires desktop shell"); },
  async pickOpenFile() { return null; },
  async pickSavePath() { return null; },
  async recentList() { return []; },
  async pushRecent() {},
  async saveDraft() {},
  async loadDraft() { return null; },
  async clearDraft() {},
  async snapshotBeforeSave() { return null; },
  async confirmClose() {},
  onOpenFile() { return noop; },
  onCloseRequest() { return noop; },
  async listFonts() { return []; },
  async listEmbeddedFonts() { return []; },
  async readFontB64() { throw new Error("font embedding requires desktop shell"); },
  async pickFontFile() { return null; },
  async importFont() { throw new Error("font embedding requires desktop shell"); },
  async checkUpdate() { return null; },
  async installUpdate() {},
  async relaunch() {},
};
