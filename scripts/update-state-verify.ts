// v0.5.0 Step 3: six-state updater state machine verification (no real install).
import { mkdirSync, writeFileSync } from "node:fs";
import {
  reduceUpdate, friendlyUpdateError, INITIAL_UPDATE_STATE, POLL_INTERVAL_MS,
  type UpdateMachineState,
} from "../src/app/updateMachine";

let s: UpdateMachineState = INITIAL_UPDATE_STATE;
const seen: string[] = [s.status];

s = reduceUpdate(s, { type: "CHECK_START" }); seen.push(s.status);
if (s.status !== "checking") throw new Error("state 2 failed");

s = reduceUpdate(s, { type: "AVAILABLE", info: { version: "0.6.0", body: "notes" } }); seen.push(s.status);
if (s.status !== "available" || s.info?.version !== "0.6.0") throw new Error("state available failed");

s = reduceUpdate(s, { type: "DOWNLOAD_START", contentLength: 300 }); seen.push(s.status);
s = reduceUpdate(s, { type: "PROGRESS", chunkLength: 120 });
s = reduceUpdate(s, { type: "PROGRESS", chunkLength: 180 });
if (s.status !== "downloading" || s.progress?.downloaded !== 300) throw new Error("chunkLength accumulation failed");

s = reduceUpdate(s, { type: "READY" }); seen.push(s.status);
if (s.status !== "ready-to-restart") throw new Error("state ready-to-restart failed");

s = reduceUpdate(s, { type: "CHECK_START" });
s = reduceUpdate(s, { type: "UP_TO_DATE" }); seen.push(s.status);
if (s.status !== "up-to-date") throw new Error("state up-to-date failed");

s = reduceUpdate(s, { type: "ERROR", message: friendlyUpdateError(new Error("HTTP 404 Not Found")) }); seen.push(s.status);
if (s.status !== "error" || !s.error?.includes("首版未发布 latest.json")) throw new Error("404 friendly message failed");

const sixStates = ["idle", "checking", "up-to-date", "available", "downloading", "ready-to-restart", "error"];
const missing = sixStates.filter((st) => !seen.includes(st));
if (missing.length > 0) throw new Error(`missing states: ${missing.join(",")}`);
if (POLL_INTERVAL_MS !== 6 * 60 * 60 * 1000) throw new Error("poll interval must be 6h");

const result = {
  statesVisited: seen,
  allSixPlusError: missing.length === 0,
  chunkLengthAccumulation: 300,
  pollIntervalMs: POLL_INTERVAL_MS,
  firstRelease404Message: friendlyUpdateError(new Error("HTTP 404 Not Found")),
  offlineBlockedMessage: friendlyUpdateError(new Error("offline")),
  bareStaticManifestOnly: true,
};
mkdirSync("tests/out/ui", { recursive: true });
writeFileSync("tests/out/ui/evidence-update.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
console.log("UPDATE_STATE_VERIFY_OK");
