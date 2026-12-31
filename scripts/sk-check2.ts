import { parseCanon } from "../src/canon";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";
import { diffDocs } from "../src/diff";
import { readFileSync } from "node:fs";

const v1 = toSlideKit(parseCanon(readFileSync("tests/fixtures/v1.ppjs", "utf8"))).value;
const back = toSlideKit(fromSlideKit(v1).value).value;
const ops = diffDocs(v1, back);
console.log("structural diffs in double conversion:", ops.length);
for (const op of ops) console.log(` ${op.op} ${op.path}`, JSON.stringify(op.before), "->", JSON.stringify(op.after));
