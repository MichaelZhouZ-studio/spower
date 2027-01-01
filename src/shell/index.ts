import { webShellPort, type ShellPort } from "./port";

export type { ShellCapabilities, ShellPort } from "./port";

export function isDesktopRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getShellPort(): Promise<ShellPort> {
  if (!isDesktopRuntime()) return webShellPort;
  const { createDesktopPort } = await import("./desktopPort");
  return createDesktopPort();
}
