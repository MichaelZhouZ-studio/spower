// Desktop-only adapter. Loaded via dynamic import only when Tauri IPC is present,
// so a plain browser dev server / .ppjs.html build never executes Tauri modules.
import type { ShellCapabilities, ShellPort } from "./port";

export function createDesktopPort(): ShellPort {
  return {
    async getCapabilities(): Promise<ShellCapabilities> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<ShellCapabilities>("spower_capabilities");
    },
  };
}
