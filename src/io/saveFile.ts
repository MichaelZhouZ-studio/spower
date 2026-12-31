/**
 * Filesystem save discipline (Node side; used by tests and CLI tooling).
 *
 * Three-stage chain: validate → canonical serialize → atomic replace
 * (write temp file, then rename) with write-then-read-back comparison.
 * The browser save path uses the same validate→canon stages and downloads
 * a Blob; atomic replace only applies to filesystem hosts.
 */

import { writeFileSync, renameSync, readFileSync, unlinkSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { validateDoc } from "../validate";
import { serializeCanon, parseCanon } from "../canon";
import type { PpjsDoc } from "../model";

export function savePpjsFile(filePath: string, doc: PpjsDoc): { warnings: number } {
  const issues = validateDoc(doc);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) {
    throw new Error(`refusing to save: ${errors.length} validation error(s), first: ${errors[0].path}: ${errors[0].message}`);
  }
  const text = serializeCanon(doc);
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, text, "utf8");
  const readBack = readFileSync(tmp, "utf8");
  if (readBack !== text) {
    unlinkSync(tmp);
    throw new Error("write-then-read-back comparison failed; aborting save");
  }
  renameSync(tmp, abs);
  return { warnings: issues.length - errors.length };
}

export function loadPpjsFile(filePath: string): { doc: PpjsDoc; text: string } {
  const text = readFileSync(filePath, "utf8");
  return { doc: parseCanon(text), text };
}
