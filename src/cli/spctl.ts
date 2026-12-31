#!/usr/bin/env node
/**
 * spctl — SPower validation CLI.
 *
 *   spctl validate <file>       print path-carrying issues; exit 1 on errors
 *   spctl canon <file>          print canonical serialization (stdout)
 *   spctl diff <a> <b>          structured diff; exit 1 when different
 */

import { readFileSync } from "node:fs";
import { parseCanon, serializeCanon } from "../canon";
import { validateDoc, type Issue } from "../validate";
import { diffDocs, type DiffOp } from "../diff";
import type { PpjsDoc } from "../model";

function fail(message: string): never {
  process.stderr.write(`spctl: ${message}\n`);
  process.exit(2);
}

function readDoc(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    fail(`cannot read ${file}: ${(e as Error).message}`);
  }
  try {
    return parseCanon(text);
  } catch (e) {
    fail(`${file} is not valid JSON: ${(e as Error).message}`);
  }
}

function formatIssue(path: string, severity: Issue["severity"], message: string): string {
  return `[${severity}] ${path || "<root>"}: ${message}`;
}

function main(argv: string[]): void {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "validate": {
      const file = args[0];
      if (!file) fail("usage: spctl validate <file>");
      const doc = readDoc(file);
      const issues = validateDoc(doc);
      const errors = issues.filter((i) => i.severity === "error");
      if (issues.length === 0) {
        process.stdout.write("OK, 0 problems\n");
        process.exit(0);
      }
      for (const i of issues) process.stdout.write(formatIssue(i.path, i.severity, i.message) + "\n");
      const summary = `${errors.length} error(s), ${issues.length - errors.length} warning(s)`;
      process.stdout.write(`${file}: ${summary}\n`);
      process.exit(errors.length > 0 ? 1 : 0);
    }
    case "canon": {
      const file = args[0];
      if (!file) fail("usage: spctl canon <file>");
      const doc = readDoc(file);
      const issues = validateDoc(doc).filter((i) => i.severity === "error");
      if (issues.length > 0) {
        for (const i of issues) process.stderr.write(formatIssue(i.path, i.severity, i.message) + "\n");
        fail("document has errors; refusing to canonicalize");
      }
      process.stdout.write(serializeCanon(doc as PpjsDoc) + "\n");
      process.exit(0);
    }
    case "diff": {
      const [fa, fb] = args;
      if (!fa || !fb) fail("usage: spctl diff <a> <b>");
      const a = readDoc(fa);
      const b = readDoc(fb);
      const errsA = validateDoc(a).filter((i) => i.severity === "error");
      const errsB = validateDoc(b).filter((i) => i.severity === "error");
      if (errsA.length > 0 || errsB.length > 0) {
        fail("refusing to diff documents with validation errors");
      }
      const ops: DiffOp[] = diffDocs(a as PpjsDoc, b as PpjsDoc);
      if (ops.length === 0) {
        process.stdout.write("no differences\n");
        process.exit(0);
      }
      for (const op of ops) {
        const mark = op.op === "add" ? "+" : op.op === "remove" ? "-" : "~";
        process.stdout.write(`${mark} ${op.path}`);
        if (op.op === "change") {
          process.stdout.write(`  ${JSON.stringify(op.before)} -> ${JSON.stringify(op.after)}`);
        } else if (op.op === "add") {
          process.stdout.write(`  ${JSON.stringify(op.after)}`);
        } else {
          process.stdout.write(`  ${JSON.stringify(op.before)}`);
        }
        process.stdout.write("\n");
      }
      process.stdout.write(`${ops.length} difference(s)\n`);
      process.exit(1);
    }
    default:
      fail("usage: spctl <validate|canon|diff> ...");
  }
}

main(process.argv.slice(2));
