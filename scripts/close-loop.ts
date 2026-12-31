/**
 * v0.1.0 验收③残余关账：脚本化复现「新建 → 编辑文字/加形状 → 保存 .ppjs → 重开内容一致」。
 * 可复现命令：npx tsx scripts/close-loop.ts
 * 浏览器实机点按仍需人工完成（见报告），本脚本提供数据链路层面的等价证据。
 */
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createStarterDeck, type PpjsDoc } from "../src/model";
import { savePpjsFile, loadPpjsFile } from "../src/io/saveFile";
import { serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";

// 1) 新建空白（starter deck）
const doc: PpjsDoc = createStarterDeck("关账验证文档");

// 2) 编辑文字：改第一页标题 html
const firstSlide = doc.slides[0];
const titleEl = firstSlide.elements.find((e) => e.type === "text");
if (!titleEl || titleEl.type !== "text") throw new Error("starter deck missing text element");
titleEl.html = "关账验证：标题已被修改 <b>加粗</b>";

// 3) 加形状：追加一个 rect shape
firstSlide.elements.push({
  id: "closureShape",
  type: "shape",
  x: 120,
  y: 120,
  w: 240,
  h: 140,
  shape: "rect",
  fill: "#336699",
  stroke: "#001133",
  strokeWidth: 1,
  radius: 8,
} as unknown as PpjsDoc["slides"][number]["elements"][number]);

// 4) 保存（内部走 validate→canon→原子替换+读回比对）
const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(resolve(here, "../tests/out"), { recursive: true });
const outPath = resolve(here, "../tests/out/close-loop.ppjs");
const saved = savePpjsFile(outPath, doc);

// 5) 重开并比对内容一致（canonical 序列化逐字节相等）
const reopened = loadPpjsFile(outPath);
const before = serializeCanon(doc);
const after = serializeCanon(reopened.doc);
const identical = before === after;

// 6) spctl 语义校验通过
const issues = validateDoc(reopened.doc);

console.log(`saved warnings: ${saved.warnings}`);
console.log(`reopened identical (canon bytes): ${identical}`);
console.log(`spctl validate: ${issues.length} problems`);
for (const i of issues) console.log(`  [${i.severity}] ${i.path}: ${i.message}`);
if (!identical || issues.some((i) => i.severity === "error")) {
  console.error("CLOSE-LOOP FAILED");
  process.exit(1);
}
console.log("CLOSE-LOOP OK: 新建→编辑→保存→重开 内容一致");
