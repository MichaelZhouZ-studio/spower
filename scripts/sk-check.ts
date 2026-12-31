import { validateDocument } from "@local/slidekit";
import { createStarterDeck } from "../src/model";
import { parseCanon } from "../src/canon";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";
import { readFileSync } from "node:fs";

// 1) starter deck
const starter = toSlideKit(createStarterDeck("验证文档"));
validateDocument(JSON.parse(JSON.stringify(starter.value)));
console.log("starter deck: SlideKit validateDocument PASS, warnings:", starter.warnings.length);

// 2) v1 fixture (texts, shape, duplicate ids, steps passthrough)
const v1 = toSlideKit(parseCanon(readFileSync("tests/fixtures/v1.ppjs", "utf8")));
validateDocument(JSON.parse(JSON.stringify(v1.value)));
console.log("v1 deck: SlideKit validateDocument PASS, warnings:", v1.warnings.length);
for (const w of v1.warnings) console.log("  warn:", w);

// 3) round trip stability: toSlideKit→fromSlideKit→toSlideKit deck equality
const deck2 = toSlideKit(fromSlideKit(v1.value).value).value;
console.log("double-conversion deck equality:", JSON.stringify(deck2) === JSON.stringify(v1.value));
