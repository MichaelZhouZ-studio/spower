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

export interface ShellPort {
  getCapabilities(): Promise<ShellCapabilities>;
}

export const WEB_CAPABILITIES: ShellCapabilities = {
  desktop: false,
  portable: false,
  updaterEnabled: false,
  version: "0.5.0",
  releasesUrl: "https://github.com/MichaelZhouZ-studio/spower/releases",
};

export const webShellPort: ShellPort = {
  async getCapabilities() {
    return WEB_CAPABILITIES;
  },
};
