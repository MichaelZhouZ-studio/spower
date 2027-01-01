// v0.5.0-patch: isolate spower's Cargo/Tauri output from machine-wide
// CARGO_TARGET_DIR (C:\typdoc-target, owned by another project).
// The override is scoped to this child process only; user/system env vars
// and other projects are never modified.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetDir = path.resolve("C:/spower-target");
const cli = path.join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: root,
  env: { ...process.env, CARGO_TARGET_DIR: targetDir },
  stdio: "inherit",
  shell: false,
});
process.exit(result.status ?? 1);
