/**
 * v0.7.0 Step 3: reproducible two-column acceptance.
 * Column 1 (editor): real UI/command entry points in shipped source.
 * Column 2 (PPTX): export → import round trip with zero silent drops.
 * Also checks A1 single-field diff, A3 canon idempotence, B1/B3 adapter
 * round trip, C1 double-source consistency, and the <p:timing> ledger.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createStarterDeck } from "../src/model";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";

const PNG_1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

function buildBasicDeck() {
  const d = createStarterDeck("v0.7.0 基本项双列验收") as unknown as Record<string, unknown>;
  // Stable docId keeps the generated fixture diff-free across verification runs.
  d.docId = "v070-dual-fixture";
  d.masters = [{
    id: "m1", name: "默认母版", background: "#203040",
    layouts: [
      { id: "l1", name: "标题与内容", background: "#24354A", elements: [
        { id: "ph1", type: "text", x: 160, y: 160, w: 2400, h: 160, html: "版式占位符", fontSize: 48 },
      ] },
      { id: "l2", name: "空白版式" },
    ],
  }];
  d.footer = { showDate: true, showNumber: true, text: "SPower v0.7.0", date: "2026-12-28" };
  d.playback = { loop: true, autoAdvanceMs: 6000 };
  const slides = d.slides as Array<Record<string, unknown>>;
  slides[0].layoutId = "l1";
  slides[0].notes = "第一页演讲者备注（native notesSlide）";
  slides[0].transition = { type: "fade", durationMs: 400 };
  slides[0].advance = { afterMs: 5000 };
  slides[0].backgroundGradient = { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#203040" }], angle: 135 };
  slides[0].elements = [
    { id: "t1", type: "text", x: 100, y: 100, w: 1200, h: 300,
      html: '标题 <a href="#s2">下一页</a>', fontSize: 64, color: "#F2F0EA",
      indent: 40, spaceBefore: 20, spaceAfter: 30, list: { type: "bullet" }, autofit: "shrink",
      link: { slideId: "s2" }, name: "主标题" },
    { id: "im1", type: "image", x: 1400, y: 100, w: 500, h: 400, src: PNG_1,
      crop: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 }, cropPreset: "custom" },
    { id: "sh1", type: "shape", shape: "rect", x: 100, y: 500, w: 500, h: 300,
      fillGradient: { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#7EA8D8" }], angle: 90 },
      stroke: "#F2F0EA", strokeDash: "dash", arrowHead: "both" },
    { id: "cx1", type: "connector", x: 650, y: 500, w: 500, h: 300,
      from: { x: 650, y: 500 }, to: { x: 1150, y: 800 }, arrow: "end", color: "#8CC7B5", strokeWidth: 4 },
    { id: "gr1", type: "group", x: 0, y: 0, w: 800, h: 600, elements: [
      { id: "gc1", type: "text", x: 50, y: 50, w: 300, h: 100, html: "组合内文字" },
      { id: "gc2", type: "shape", shape: "ellipse", x: 400, y: 200, w: 200, h: 200, fill: "#8CC7B5" },
    ] },
    { id: "tb1", type: "table", x: 1200, y: 600, w: 900, h: 400,
      columns: [{ w: 300 }, { w: 300 }, { w: 300 }],
      rows: [
        { cells: [{ html: "合并格", colSpan: 2, border: "1px solid #8CC7B5", bg: "#1B2229" }, { html: "C" }] },
        { cells: [{ html: "A" }, { html: "B" }, { html: "D" }] },
      ] },
    { id: "ch1", type: "chart", x: 100, y: 900, w: 900, h: 500,
      option: { type: "bar", xAxis: { data: ["Q1", "Q2"] }, series: [{ name: "S1", data: [12, 18] }] } },
  ];
  slides.push({
    id: "s2", name: "隐藏与背景图", hidden: true,
    backgroundImage: { src: PNG_1, fit: "cover" },
    advance: { afterMs: 3000 },
    notes: "第二页备注",
    elements: [{ id: "h1", type: "text", x: 100, y: 100, w: 800, h: 200, html: "隐藏页内容", hidden: true, name: "隐藏文本" }],
  });
  return parseCanon(JSON.stringify(d));
}

const doc = buildBasicDeck();
mkdirSync("tests/fixtures", { recursive: true });
writeFileSync("tests/fixtures/v070-basic.ppjs", serializeCanon(doc), "utf8");

// --- Column 1: editor entry points (shipped source, no placeholders) ---
const uiSources = ["src/app/BasicFeaturesPanel.tsx", "src/app/Ribbon.tsx", "src/app/App.tsx",
  "src/app/basicCommands.ts", "src/app/presentController.ts", "src/app/exportBrowser.ts",
  "src/app/pptxBrowser.ts", "src/app/Backstage.tsx", "src/export/staticSlide.ts"]
  .map((p) => readFileSync(p, "utf8")).join("\n");
const uiChecks: Array<[string, RegExp]> = [
  ["F03 背景色/图/渐变", /本页渐变背景已应用/],
  ["F05 主题色与字体", /主题字体已更新/],
  ["F06 母版/版式/占位符", /已向版式 .* 添加占位符/],
  ["F07 隐藏或跳过幻灯片", /当前页已隐藏（放映跳过）/],
  ["F09 自动幻灯片编号", /自动幻灯片编号已更新/],
  ["F11 缩进与间距", /spaceBefore/],
  ["F12 项目符号与编号列表", /编号列表/],
  ["F13 格式刷", /格式刷已应用/],
  ["F14 查找与替换", /已替换 \$\{c\} 处/],
  ["F15 拼写检查", /检查英文拼写/],
  ["F17 自动适应", /自动适应：/],
  ["F19 图片插入/替换/裁剪", /已应用裁剪/],
  ["F22 连接线", /已插入连接线/],
  ["F23 组合与取消组合", /已取消组合/],
  ["F25 渐变/虚线/箭头", /形状渐变已更新/],
  ["F29 表格行列", /表格：\$\{label\}/],
  ["F30 合并拆分", /"合并", "merge"/],
  ["F31 逐格边框底纹", /单元格边框已更新/],
  ["F32 图表数据", /图表系列数据已更新/],
  ["F36 超链接", /已设置跳转到/],
  ["F42/F43 音视频插入", /已插入\$\{kind === "audio" \? "音频" : "视频"\}/],
  ["F47 演讲者备注", /备注已更新/],
  ["F50 定时换页与循环", /循环放映已更新/],
  ["F55 导入 PPTX", /onImportPptx|importPptxInBrowser/],
  ["F56 导出 PPTX", /onExportPptx|exportPptxInBrowser/],
  ["F61 讲义与备注页", /openHandoutExport|openNotesPagesExport/],
  ["F64 JPEG 导出", /exportSlideJpeg|image\/jpeg/],
];
const col1 = uiChecks.map(([name, re]) => ({ feature: name, editor: re.test(uiSources) }));
const col1Pass = col1.filter((x) => x.editor).length;

// --- Column 2: PPTX round trip ---
const errors = validateDoc(doc).filter((i) => i.severity === "error");
if (errors.length) throw new Error(`fixture invalid: ${JSON.stringify(errors)}`);
const exported = ppjsToPptx(doc);
const zip = readZip(exported.pptx);
const imported = pptxToPpjs(exported.pptx);
const rtErrors = validateDoc(imported.doc).filter((i) => i.severity === "error");
const rtDiff = diffDocs(doc, imported.doc).filter((o) => o.path !== "pptxRaw");
const nativeCodes = ["NATIVE_PARAGRAPH_EXTRAS", "NATIVE_LIST", "NATIVE_AUTOFIT", "NATIVE_LINK",
  "NATIVE_TEXT_LINK", "NATIVE_GRADIENT", "NATIVE_DASH", "NATIVE_ARROW", "NATIVE_CROP",
  "NATIVE_TABLE_MERGE", "NATIVE_TABLE_BORDER", "NATIVE_CONNECTOR", "NATIVE_GROUP",
  "NATIVE_BG_GRADIENT", "NATIVE_BG_IMAGE", "NATIVE_HIDDEN", "NATIVE_NOTES", "NATIVE_ADVANCE",
  "NATIVE_LOOP", "NATIVE_LAYOUT", "NATIVE_FOOTER_VISIBILITY", "NATIVE_TABLE", "NATIVE_IMAGE", "NATIVE_TEXT"];
const missingNative = nativeCodes.filter((c) => !exported.ledger.some((e) => e.code === c && e.category === "carried"));
const droppedWithFields = exported.ledger.filter((e) => e.category === "dropped")
  .map((e) => ({ code: e.code, preserved: e.source in exported.raw.fields || e.source in exported.raw.passthrough || e.source in exported.raw.unmapped }))
  .filter((x) => !x.preserved);

// --- A1 / A3 / B1 / B3 / C1 ---
const v1 = parseCanon(readFileSync("tests/fixtures/v1.ppjs", "utf8"));
const v2 = parseCanon(readFileSync("tests/fixtures/v2.ppjs", "utf8"));
const a1 = diffDocs(v1, v2);
const a3 = serializeCanon(parseCanon(serializeCanon(doc))) === serializeCanon(doc);
const deck = toSlideKit(doc).value;
const backFromDeck = fromSlideKit(deck).value;
const b1 = diffDocs(doc, backFromDeck).filter((o) => o.path !== "pptxRaw");
const b3 = serializeCanon(parseCanon(serializeCanon(backFromDeck))) === serializeCanon(backFromDeck);
const c1SaveReopen = serializeCanon(backFromDeck) === serializeCanon(doc);
const c1Pptx = serializeCanon(parseCanon(serializeCanon(imported.doc))) === serializeCanon(imported.doc);

if (b1.length || rtDiff.length) {
  console.error("ADAPTER_DIFF", JSON.stringify(b1));
  console.error("PPTX_DIFF", JSON.stringify(rtDiff));
}
const result = {
  col1: { passed: col1Pass, total: col1.length, items: col1 },
  col2: {
    fixture: "tests/fixtures/v070-basic.ppjs",
    pptxBytes: exported.pptx.length,
    parts: zip.size,
    notesPart: zip.has("ppt/notesSlides/notesSlide1.xml"),
    notesMasterPart: zip.has("ppt/notesMasters/notesMaster1.xml"),
    validateErrors: errors.length + rtErrors.length,
    diffPaths: rtDiff.length,
    nativeCarried: exported.ledger.filter((e) => e.category === "carried").length,
    nativeMissing: missingNative,
    droppedWithoutPreservation: droppedWithFields,
  },
  scenarios: { A1_singleDiff: a1.length, A3_canonIdempotent: a3, B1_adapterDiff: b1.length,
    B3_adapterCanonIdempotent: b3, C1_saveReopenEqual: c1SaveReopen, C1_pptxCanonIdempotent: c1Pptx },
};
console.log(JSON.stringify(result, null, 2));
const ok = col1Pass === col1.length && result.col2.validateErrors === 0 && result.col2.diffPaths === 0
  && missingNative.length === 0 && droppedWithFields.length === 0
  && a1.length === 1 && a3 && b1.length === 0 && b3 && c1SaveReopen && c1Pptx;
console.log(`V070_DUAL_OK=${ok}`);
if (!ok) process.exit(1);
