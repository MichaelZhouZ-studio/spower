/**
 * v0.6.0 Step 2/3: static geometry + element-level bidirectional PPTX mapping.
 *
 * - Export uses our own dependency-free ECMA-376 writer (ZIP via node:zlib).
 * - Import parses slide XML/presentation/rels/custom properties into .ppjs.
 * - Unmapped XML and dropped JSON-only fields travel in PPTX_RAW
 *   (docProps/custom.xml → .ppjs additive field `pptxRaw`), never silently lost.
 * - `<p:timing>` injection is supplied by ./timing.ts (Step 3), merge-safe.
 */

import { resolveSize, type PpjsDoc, type PpjsElement, type Slide } from "../model";
import { serializeCanon, parseCanon } from "../canon";
import { readZip, writeZip, type ZipEntries } from "./zip";
import { FidelityLedger, RAW_CUSTOM_PROPERTY, xmlAttrEscape, xmlDecode, xmlEscape,
  type FidelityEntry, type PptxRawBlock } from "./ledger";
import { buildElementXml, emu, fontSizeFromSz, nsP, nsR, rgb,
  parseDataUri, unitsFromEmu } from "./ooxml";
import { buildSlideTimingXml, parseSlideTimingXml } from "./timing";

const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_OFFICE = `${nsR}/officeDocument`;
const REL_SLIDE = `${nsR}/slide`;
const REL_IMAGE = `${nsR}/image`;
const REL_SLIDE_LAYOUT = `${nsR}/slideLayout`;
const REL_SLIDE_MASTER = `${nsR}/slideMaster`;
const REL_THEME = `${nsR}/theme`;

export interface PptxExportResult {
  pptx: Buffer;
  ledger: FidelityEntry[];
  raw: PptxRawBlock;
  warnings: string[];
}

export interface PptxImportResult {
  doc: PpjsDoc;
  ledger: FidelityEntry[];
  raw?: PptxRawBlock;
  warnings: string[];
}

const xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function relsXml(rels: Array<{ id: string; type: string; target: string; external?: boolean }>): string {
  return xmlDecl + `<Relationships xmlns="${REL_NS}">` + rels.map((r) =>
    `<Relationship Id="${r.id}" Type="${r.type}" Target="${xmlAttrEscape(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`,
  ).join("") + `</Relationships>`;
}

function contentTypesXml(entries: ZipEntries): string {
  const defaults: Record<string, string> = {
    rels: "application/vnd.openxmlformats-package.relationships+xml",
    xml: "application/xml",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml",
    mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  };
  const overrides: Record<string, string> = {
    "/ppt/presentation.xml": "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
    "/ppt/slideMasters/slideMaster1.xml": "application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml",
    "/ppt/slideLayouts/slideLayout1.xml": "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml",
    "/ppt/theme/theme1.xml": "application/vnd.openxmlformats-officedocument.theme+xml",
    "/ppt/presProps.xml": "application/vnd.openxmlformats-officedocument.presentationml.presProps+xml",
    "/ppt/viewProps.xml": "application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml",
    "/ppt/tableStyles.xml": "application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml",
    "/docProps/core.xml": "application/vnd.openxmlformats-package.core-properties+xml",
    "/docProps/app.xml": "application/vnd.openxmlformats-officedocument.extended-properties+xml",
    "/docProps/custom.xml": "application/vnd.openxmlformats-officedocument.custom-properties+xml",
  };
  for (const name of entries.keys()) {
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
      overrides[`/${name}`] = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
    }
  }
  return xmlDecl + `<Types xmlns="${CT_NS}">` +
    Object.entries(defaults).map(([ext, ct]) => `<Default Extension="${ext}" ContentType="${ct}"/>`).join("") +
    Object.entries(overrides).map(([part, ct]) => `<Override PartName="${part}" ContentType="${ct}"/>`).join("") +
    `</Types>`;
}

const THEME_XML = xmlDecl +
  `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="SPower">` +
  `<a:themeElements>` +
  `<a:clrScheme name="SPower">` +
  `<a:dk1><a:srgbClr val="101418"/></a:dk1><a:lt1><a:srgbClr val="FCF8F6"/></a:lt1>` +
  `<a:dk2><a:srgbClr val="1B2229"/></a:dk2><a:lt2><a:srgbClr val="F2F0EA"/></a:lt2>` +
  `<a:accent1><a:srgbClr val="ED7D31"/></a:accent1><a:accent2><a:srgbClr val="F2B880"/></a:accent2>` +
  `<a:accent3><a:srgbClr val="8CC7B5"/></a:accent3><a:accent4><a:srgbClr val="FF9E8A"/></a:accent4>` +
  `<a:accent5><a:srgbClr val="7EA8D8"/></a:accent5><a:accent6><a:srgbClr val="C8A2E0"/></a:accent6>` +
  `<a:hlink><a:srgbClr val="ED7D31"/></a:hlink><a:folHlink><a:srgbClr val="8CC7B5"/></a:folHlink>` +
  `</a:clrScheme>` +
  `<a:fontScheme name="SPower"><a:majorFont><a:latin typeface="Aptos Display"/><a:ea typeface="DengXian"/></a:majorFont>` +
  `<a:minorFont><a:latin typeface="Aptos"/><a:ea typeface="DengXian"/></a:minorFont></a:fontScheme>` +
  `<a:fmtScheme name="SPower"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>` +
  `<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>` +
  `<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>` +
  `<a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>` +
  `<a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>` +
  `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>` +
  `<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
  `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>` +
  `<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>` +
  `</a:fmtScheme></a:themeElements></a:theme>`;

const SLIDE_MASTER_XML = xmlDecl +
  `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:r="${nsR}" xmlns:p="${nsP}">` +
  `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="101418"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
  `<p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" ` +
  `accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
  `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;

const SLIDE_LAYOUT_XML = xmlDecl +
  `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:r="${nsR}" xmlns:p="${nsP}" type="blank" preserve="1">` +
  `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
  `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

/** Build a minimal, PowerPoint-openable .pptx from .ppjs. */
export function ppjsToPptx(doc: PpjsDoc, extraLedger?: FidelityLedger): PptxExportResult {
  // no-downgrade: never accept unknown effects; validateDoc is the gate.
  const ledger = extraLedger ?? new FidelityLedger();
  const warnings: string[] = [];
  const size = resolveSize(doc);
  const entries: ZipEntries = new Map();
  const docRaw = (doc as unknown as Record<string, unknown>).pptxRaw as PptxRawBlock | undefined;
  if (docRaw?.format === "spower/pptx-raw") {
    for (const [k, v] of Object.entries(docRaw.fields)) ledger.fields[k] = v;
    for (const [k, v] of Object.entries(docRaw.passthrough ?? {})) ledger.passthrough[k] = v;
    for (const [k, v] of Object.entries(docRaw.unmapped)) ledger.unmapped[k] = v;
    for (const e of docRaw.ledger) if (!ledger.list().some((x) => x.code === e.code && x.source === e.source)) ledger.add(e.code, e.category, e.source, e.explanation);
  }

  // Verbatim passthrough (PPTX_RAW) — never counted as carried PPTX fidelity.
  const docFields = doc as unknown as Record<string, unknown>;
  for (const key of ["docId", "meta", "theme", "assets", "fonts", "motionTokens", "motionFacts", "motionSeed"]) {
    if (docFields[key] !== undefined) ledger.passthroughField(key, docFields[key]);
  }
  // Doc-level json-only fields → dropped + preserved in raw block
  for (const key of ["motionFacts", "motionSeed"] as const) {
    if (docFields[key] !== undefined) {
      ledger.preserveField(key, docFields[key], "DROP_MOTION_FACTS_SEED",
        "condition evaluation environment has no PPTX semantic equivalent; preserved in PPTX_RAW");
    }
  }
  if (doc.motionTokens !== undefined) {
    ledger.preserveField("motionTokens", doc.motionTokens, "DROP_MOTION_TOKENS",
      "motion token names have no PPTX equivalent; resolved numeric ms are exported; preserved in PPTX_RAW");
  }

  const slides = doc.slides ?? [];
  const presRels: Array<{ id: string; type: string; target: string }> = [
    { id: "rId1", type: REL_SLIDE_MASTER, target: "slideMasters/slideMaster1.xml" },
  ];
  const sldIdXml: string[] = [];

  slides.forEach((slide: Slide, si: number) => {
    const slideNo = si + 1;
    const slidePath = `ppt/slides/slide${slideNo}.xml`;
    const relsPath = `ppt/slides/_rels/slide${slideNo}.xml.rels`;
    const rId = `rId${si + 2}`;
    presRels.push({ id: rId, type: REL_SLIDE, target: `slides/slide${slideNo}.xml` });
    sldIdXml.push(`<p:sldId id="${255 + si}" r:id="${rId}"/>`);

    const shapeRels: Array<{ id: string; type: string; target: string; external?: boolean }> = [
      { id: "rId1", type: REL_SLIDE_LAYOUT, target: "../slideLayouts/slideLayout1.xml" },
    ];
    ledger.passthroughField(`slides[${si}].steps`, slide.steps ?? []);
    if (slide.notes !== undefined) ledger.passthroughField(`slides[${si}].notes`, slide.notes);
    if (slide.transition !== undefined) ledger.passthroughField(`slides[${si}].transition`, slide.transition);
    if (slide.hidden !== undefined) ledger.passthroughField(`slides[${si}].hidden`, slide.hidden);
    const shapes: string[] = [];
    const shapeIds = new Map<string, number>();
    let shapeId = 2;
    for (let ei = 0; ei < (slide.elements ?? []).length; ei++) {
      const el = slide.elements[ei] as unknown as Record<string, unknown>;
      const source = `slides[${si}].elements[${ei}]`;
      // Path B extended attributes (source/style/customTag) are preserved verbatim.
      for (const key of ["customTag", "source", "style", "fit", "radius"]) {
        if (el[key] !== undefined) {
          ledger.preserveField(`${source}.${key}`, el[key], "DROP_EXTENDED_FIELDS",
            `extended field ${key} has no PPTX semantic slot; preserved in PPTX_RAW`);
        }
      }
      ledger.passthroughField(`${source}`, el);
      const ownId = shapeId++;
      const built = buildElementXml(el, ownId, ledger, source, doc.assets as Record<string, unknown> | undefined);
      if (!built.xml) continue;
      shapes.push(built.xml);
      shapeIds.set(String(el.id ?? `el${ownId}`), ownId);
      built.media.forEach((m, mi) => {
        entries.set(`ppt/media/${m.name}`, m.data);
        const mediaRelId = mi === 0 ? `rId${ownId}` : `rId${ownId}m${mi}`;
        shapeRels.push({ id: mediaRelId, type: m.relType, target: `../media/${m.name}` });
        if (el.type === "media" && m.relType.includes("/video")) {
          const poster = (typeof el.poster === "string" && /^data:/.test(el.poster)) ? el.poster : null;
          if (poster) {
            const p = parseDataUri(poster);
            if (p) {
              const pName = `poster-${ownId}.${p.ext}`;
              entries.set(`ppt/media/${pName}`, p.data);
              shapeRels.push({ id: `rId${ownId}p`, type: REL_IMAGE, target: `../media/${pName}` });
            }
          }
        }
      });
    }

    // transition: morph → <p:transition><p14:morph option="byObject"/></p:transition>
    let transitionXml = "";
    const tr = slide.transition as { type?: string; durationMs?: number } | string | undefined;
    const trType = typeof tr === "string" ? tr : tr?.type;
    if (trType === "morph") {
      transitionXml = `<p:transition xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:morph option="byObject"/></p:transition>`;
      ledger.add("APPROX_MORPH", "approximated", `slides[${si}].transition`,
        "mapped to <p14:morph option=\"byObject\"/>; smooth morph requires PowerPoint 2019+");
    } else if (trType === "fade") {
      transitionXml = `<p:transition spd="med"><p:fade/></p:transition>`;
      ledger.add("NATIVE_TRANSITION", "carried", `slides[${si}].transition`, "fade → <p:fade/>");
    }

    // <p:timing> (Step 3): merge-safe; preserves existing slide XML timing if any.
    const timingXml = buildSlideTimingXml(slide, si, ledger, doc.motionTokens, doc.motionFacts, doc.motionSeed, shapeIds);

    const bg = slide.background ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${rgb(slide.background, "101418")}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : "";
    entries.set(slidePath, Buffer.from(xmlDecl +
      `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${nsR}" xmlns:p="${nsP}"${slide.hidden ? ' show="0"' : ""}>` +
      `<p:cSld${slide.name ? ` name="${xmlAttrEscape(slide.name)}"` : ""}>${bg}` +
      `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
      shapes.join("") + `</p:spTree></p:cSld>` +
      transitionXml + timingXml + `</p:sld>`, "utf8"));
    entries.set(relsPath, Buffer.from(relsXml(shapeRels), "utf8"));
  });

  entries.set("[Content_Types].xml", Buffer.from(contentTypesXml(entries), "utf8"));
  entries.set("_rels/.rels", Buffer.from(relsXml([
    { id: "rId1", type: REL_OFFICE, target: "ppt/presentation.xml" },
    { id: "rId2", type: `${nsR}/metadata/core-properties`, target: "docProps/core.xml" },
    { id: "rId3", type: `${nsR}/extended-properties`, target: "docProps/app.xml" },
    { id: "rId4", type: `${nsR}/custom-properties`, target: "docProps/custom.xml" },
  ]), "utf8"));
  entries.set("ppt/presentation.xml", Buffer.from(xmlDecl +
    `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${nsR}" xmlns:p="${nsP}">` +
    `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${sldIdXml.join("")}</p:sldIdLst>` +
    `<p:sldSz cx="${emu(size.width)}" cy="${emu(size.height)}" type="custom"/>` +
    `<p:notesSz cx="${emu(size.width)}" cy="${emu(size.height)}"/>` +
    `<p:defaultTextStyle><a:defPPr><a:defRPr lang="zh-CN"/></a:defPPr></p:defaultTextStyle>` +
    `</p:presentation>`, "utf8"));
  entries.set("ppt/_rels/presentation.xml.rels", Buffer.from(relsXml([
    ...presRels,
    { id: `rId${slides.length + 2}`, type: `${nsR}/presProps`, target: "presProps.xml" },
    { id: `rId${slides.length + 3}`, type: `${nsR}/viewProps`, target: "viewProps.xml" },
    { id: `rId${slides.length + 4}`, type: REL_THEME, target: "theme/theme1.xml" },
    { id: `rId${slides.length + 5}`, type: `${nsR}/tableStyles`, target: "tableStyles.xml" },
  ]), "utf8"));
  entries.set("ppt/slideMasters/slideMaster1.xml", Buffer.from(SLIDE_MASTER_XML, "utf8"));
  entries.set("ppt/slideMasters/_rels/slideMaster1.xml.rels", Buffer.from(relsXml([
    { id: "rId1", type: REL_SLIDE_LAYOUT, target: "../slideLayouts/slideLayout1.xml" },
    { id: "rId2", type: REL_THEME, target: "../theme/theme1.xml" },
  ]), "utf8"));
  entries.set("ppt/slideLayouts/slideLayout1.xml", Buffer.from(SLIDE_LAYOUT_XML, "utf8"));
  entries.set("ppt/slideLayouts/_rels/slideLayout1.xml.rels", Buffer.from(relsXml([
    { id: "rId1", type: REL_SLIDE_MASTER, target: "../slideMasters/slideMaster1.xml" },
  ]), "utf8"));
  entries.set("ppt/theme/theme1.xml", Buffer.from(THEME_XML, "utf8"));
  entries.set("ppt/presProps.xml", Buffer.from(xmlDecl + `<p:presentationPr xmlns:p="${nsP}"/>`, "utf8"));
  entries.set("ppt/viewProps.xml", Buffer.from(xmlDecl + `<p:viewPr xmlns:p="${nsP}" lastView="sldView"><p:normalViewPr/><p:slideViewPr/><p:outlineViewPr/><p:notesTextViewPr/><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`, "utf8"));
  entries.set("ppt/tableStyles.xml", Buffer.from(xmlDecl + `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`, "utf8"));
  entries.set("docProps/core.xml", Buffer.from(xmlDecl +
    `<cp:coreProperties xmlns:cp="${nsR}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${xmlEscape(doc.title || "")}</dc:title><dc:creator>SPower</dc:creator><cp:lastModifiedBy>SPower</cp:lastModifiedBy>` +
    `</cp:coreProperties>`, "utf8"));
  entries.set("docProps/app.xml", Buffer.from(xmlDecl +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SPower 0.6.0</Application><Slides>${slides.length}</Slides></Properties>`, "utf8"));
  entries.set("docProps/custom.xml", Buffer.from(xmlDecl +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">` +
    `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="${RAW_CUSTOM_PROPERTY}">` +
    `<vt:lpwstr>${Buffer.from(JSON.stringify(ledger.toRawBlock()), "utf8").toString("base64")}</vt:lpwstr></property></Properties>`, "utf8"));

  return { pptx: writeZip(entries), ledger: ledger.list(), raw: ledger.toRawBlock(), warnings };
}

// ---------------- import ----------------------------------------------------

function attr(tag: string, name: string): string {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? xmlDecode(m[1]) : "";
}

function stripTags(s: string): string {
  return xmlDecode(s.replace(/<[^>]+>/g, ""));
}

/** Parse a slide XML's <p:spTree> into .ppjs elements (best-effort, ledger-visible). */
function parseSlideXml(slideXml: string, si: number, rels: Map<string, string>,
  entries: ZipEntries, ledger: FidelityLedger): { slide: Slide; timing?: string; unmapped: string[] } {
  const cSld = /<p:cSld\b[^>]*>([\s\S]*?)<\/p:cSld>/.exec(slideXml);
  const body = cSld?.[1] ?? slideXml;
  const tree = /<p:spTree\b[^>]*>([\s\S]*)<\/p:spTree>/.exec(body)?.[1] ?? "";
  const bgColor = /<p:bg[\s\S]*?<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(body)?.[1];
  const name = attr(/<p:cSld\b[^>]*>/.exec(slideXml)?.[0] ?? "", "name");
  const hidden = /<p:sld\b[^>]*\bshow="0"/.test(slideXml);
  const transition = /<p14:morph\b/.test(slideXml) ? { type: "morph" }
    : /<p:fade\b/.test(slideXml) ? { type: "fade" } : undefined;
  const timing = /<p:timing>[\s\S]*?<\/p:timing>/.exec(slideXml)?.[0];

  const elements: PpjsElement[] = [];
  const unmapped: string[] = [];
  // Split top-level children of spTree by scanning tags at depth 0.
  const children: string[] = [];
  let depth = 0, start = -1;
  const tagRe = /<(\/?)([A-Za-z0-9:_-]+)\b[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(tree))) {
    const [, close, , self] = m;
    if (close) {
      depth--;
      if (depth === 0 && start >= 0) { children.push(tree.slice(start, tagRe.lastIndex)); start = -1; }
    } else {
      if (depth === 0) start = m.index;
      if (!self) depth++;
      else if (depth === 0 && start >= 0) { children.push(tree.slice(start, tagRe.lastIndex)); start = -1; }
    }
  }

  for (const child of children) {
    const kind = /^<p:(sp|pic|graphicFrame|grpSp|cxnSp)\b/.exec(child)?.[1];
    const source = `slides[${si}].elements[${elements.length}]`;
    const cNvPr = /<p:cNvPr\b[^>]*\/?>/.exec(child)?.[0] ?? "";
    const id = attr(cNvPr, "name") || attr(cNvPr, "id") || `el${elements.length + 1}`;
    const off = /<a:off\b[^>]*\/?>/.exec(child)?.[0] ?? "";
    const ext = /<a:ext\b[^>]*\/?>/.exec(child)?.[0] ?? "";
    const x = unitsFromEmu(Number(attr(off, "x") || 0));
    const y = unitsFromEmu(Number(attr(off, "y") || 0));
    const w = unitsFromEmu(Number(attr(ext, "cx") || 0));
    const h = unitsFromEmu(Number(attr(ext, "cy") || 0));
    const rotVal = Number(attr(/<a:xfrm\b[^>]*>/.exec(child)?.[0] ?? "", "rot") || 0) / 60000;
    const rotation = rotVal ? Math.round(rotVal * 100) / 100 : 0;
    const base = { id, x, y, w, h, ...(rotation ? { rotation } : {}) };

    if (kind === "sp") {
      const prst = attr(/<a:prstGeom\b[^>]*>/.exec(child)?.[0] ?? "", "prst");
      const bodyPr = /<p:txBody>([\s\S]*?)<\/p:txBody>/.exec(child)?.[1] ?? "";
      const textRuns = [...bodyPr.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)];
      const html = textRuns.map((r) => {
        const rPr = /<a:rPr\b[^>]*>/.exec(r[1])?.[0] ?? "";
        let t = xmlEscape(stripTags(/<a:t>([\s\S]*?)<\/a:t>/.exec(r[1])?.[1] ?? ""));
        if (/\bb="1"/.test(rPr)) t = `<b>${t}</b>`;
        if (/\bi="1"/.test(rPr)) t = `<i>${t}</i>`;
        if (/\bu="sng"/.test(rPr)) t = `<u>${t}</u>`;
        if (/\bstrike="sngStrike"/.test(rPr)) t = `<s>${t}</s>`;
        return t;
      }).join("");
      const color = /<a:rPr\b[^>]*>[\s\S]*?<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(bodyPr)?.[1];
      const sz = Number(attr(/<a:rPr\b[^>]*>/.exec(bodyPr)?.[0] ?? "", "sz") || 0);
      const algn = attr(/<a:pPr\b[^>]*\/?>/.exec(bodyPr)?.[0] ?? "", "algn");
      if (html || !["rect", "ellipse", "line"].includes(prst)) {
        ledger.add("NATIVE_TEXT", "carried", source, "<p:sp><p:txBody> → text");
        elements.push({
          ...base, type: "text", html: html || "",
          ...(sz ? { fontSize: fontSizeFromSz(sz) } : {}),
          ...(color ? { color: `#${color}` } : {}),
          ...(algn === "ctr" ? { align: "center" } : algn === "r" ? { align: "right" } : {}),
        } as unknown as PpjsElement);
      } else {
        const fill = /<p:spPr>[\s\S]*?<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(child)?.[1];
        const stroke = /<a:ln\b[^>]*>[\s\S]*?<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(child)?.[1];
        ledger.add("NATIVE_SHAPE", "carried", source, `<a:prstGeom prst="${prst}"> → shape`);
        elements.push({
          ...base, type: "shape", shape: prst === "ellipse" ? "ellipse" : prst === "line" ? "line" : "rect",
          ...(fill ? { fill: `#${fill}` } : {}),
          ...(stroke ? { stroke: `#${stroke}` } : {}),
        } as unknown as PpjsElement);
      }
    } else if (kind === "pic") {
      const embed = attr(/<a:blip\b[^>]*\/?>/.exec(child)?.[0] ?? "", "r:embed");
      const link = attr(/<a:(videoFile|audioFile)\b[^>]*\/?>/.exec(child)?.[0] ?? "", "r:link");
      const target = rels.get(link || embed);
      const ext = target ? target.split(".").pop()?.toLowerCase() ?? "" : "";
      const data = target ? entries.get(`ppt/${target.replace(/^\.\//, "")}`) ?? entries.get(target) : undefined;
      const dataUri = data ? `data:${ext === "svg" ? "image/svg+xml" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "mp4" ? "video/mp4" : "application/octet-stream"};base64,${data.toString("base64")}` : "";
      if (link || ["mp4", "webm", "mp3", "m4a", "wav"].includes(ext)) {
        ledger.add("APPROX_MEDIA", "approximated", source, "media relationship → media element (flags from PPTX_RAW)");
        elements.push({ ...base, type: "media", kind: ["mp3", "m4a", "wav"].includes(ext) ? "audio" : "video",
          src: dataUri, poster: "", fit: "contain", controls: true } as unknown as PpjsElement);
      } else if (ext === "svg" || /\.svg$/i.test(target ?? "")) {
        ledger.add("APPROX_SVG", "approximated", source, "svg blip → svg element (css from PPTX_RAW)");
        elements.push({ ...base, type: "svg", markup: data?.toString("utf8") ?? "", css: "" } as unknown as PpjsElement);
      } else {
        ledger.add("NATIVE_IMAGE", "carried", source, "<p:pic><a:blip> → image data: URI");
        elements.push({ ...base, type: "image", src: dataUri } as unknown as PpjsElement);
      }
    } else if (kind === "graphicFrame") {
      const tableXml = /<a:tbl>([\s\S]*?)<\/a:tbl>/.exec(child)?.[1];
      if (tableXml) {
        const columns = [...tableXml.matchAll(/<a:gridCol w="(\d+)"/g)]
          .map((g) => ({ w: unitsFromEmu(Number(g[1])) }));
        const rows = [...tableXml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((r) => ({
          cells: [...r[1].matchAll(/<a:tc>([\s\S]*?)<\/a:tc>/g)].map((c) => ({
            html: stripTags(/<a:t>([\s\S]*?)<\/a:t>/g.exec(c[1])?.[1] ?? ""),
          })),
        }));
        ledger.add("NATIVE_TABLE", "carried", source, "<a:tbl> → table columns/rows");
        elements.push({ ...base, type: "table", columns, rows } as unknown as PpjsElement);
      } else {
        ledger.add("DROP_GRAPHIC_FRAME", "dropped", source, "unmapped graphicFrame preserved in PPTX_RAW");
        ledger.preserveXml(`slides[${si}].graphicFrame[${elements.length}]`, child);
        unmapped.push(child);
      }
    } else if (kind) {
      ledger.add("DROP_UNMAPPED_SHAPE", "dropped", source, `<p:${kind}> preserved verbatim in PPTX_RAW`);
      ledger.preserveXml(`slides[${si}].${kind}[${elements.length}]`, child);
      unmapped.push(child);
    }
  }

  const timingSteps = timing ? parseSlideTimingXml(timing, elements, si, ledger) : [];
  return {
    slide: {
      id: `s${si + 1}`, name: name || undefined, background: bgColor ? `#${bgColor}` : undefined,
      hidden: hidden || undefined, transition, elements, steps: timingSteps,
    } as Slide,
    timing, unmapped,
  };
}

export function pptxToPpjs(pptx: Buffer): PptxImportResult {
  const entries = readZip(pptx);
  const ledger = new FidelityLedger();
  const warnings: string[] = [];
  const pres = entries.get("ppt/presentation.xml")?.toString("utf8");
  if (!pres) throw new Error("invalid PPTX: missing ppt/presentation.xml");
  const sldSz = /<p:sldSz\b[^>]*\/?>/.exec(pres)?.[0] ?? "";
  const width = unitsFromEmu(Number(attr(sldSz, "cx") || emu(3840)));
  const height = unitsFromEmu(Number(attr(sldSz, "cy") || emu(2160)));
  const ratio = width / height === 4 / 3 ? "4:3" : width / height === 16 / 9 ? "16:9" : "custom";
  const presRelsXml = entries.get("ppt/_rels/presentation.xml.rels")?.toString("utf8") ?? "";
  const presRels = new Map<string, string>();
  for (const r of presRelsXml.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    presRels.set(attr(r[0], "Id"), attr(r[0], "Target"));
  }
  const slideIds = [...pres.matchAll(/<p:sldId\b[^>]*\/?>/g)].map((x) => attr(x[0], `r:id`));
  const slides: Slide[] = [];
  slideIds.forEach((rid, si) => {
    const target = presRels.get(rid);
    if (!target) { warnings.push(`slide ${si + 1} relationship missing`); return; }
    const slidePath = `ppt/${target.replace(/^\/?/, "").replace(/\.\.\//g, "")}`;
    const slideXml = entries.get(slidePath)?.toString("utf8");
    if (!slideXml) { warnings.push(`slide ${si + 1} part missing: ${slidePath}`); return; }
    const relsPath = slidePath.replace(/([^/]+)$/, "_rels/$1.rels");
    const rels = new Map<string, string>();
    for (const r of (entries.get(relsPath)?.toString("utf8") ?? "").matchAll(/<Relationship\b[^>]*\/?>/g)) {
      rels.set(attr(r[0], "Id"), attr(r[0], "Target"));
    }
    const parsed = parseSlideXml(slideXml, si, rels, entries, ledger);
    if (parsed.timing) ledger.preserveXml(`slides[${si}].timing`, parsed.timing);
    for (const u of parsed.unmapped) ledger.preserveXml(`slides[${si}].unmappedXml`, u);
    slides.push(parsed.slide);
  });

  // Restore PPTX_RAW (unmapped XML + dropped json-only fields + ledger)
  let raw: PptxRawBlock | undefined;
  const custom = entries.get("docProps/custom.xml")?.toString("utf8") ?? "";
  const rawMatch = new RegExp(`<property[^>]*name="${RAW_CUSTOM_PROPERTY}"[^>]*>\\s*<vt:lpwstr>([^<]+)</vt:lpwstr>`).exec(custom);
  if (rawMatch) {
    try {
      const decoded = Buffer.from(rawMatch[1], "base64").toString("utf8");
      const parsed = JSON.parse(decoded) as PptxRawBlock;
      if (parsed.format === "spower/pptx-raw") {
        raw = parsed;
        for (const e of parsed.ledger) {
          if (!ledger.list().some((x) => x.code === e.code && x.source === e.source)) ledger.add(e.code, e.category, e.source, e.explanation);
        }
        for (const [k, v] of Object.entries(parsed.unmapped)) ledger.unmapped[k] = v;
        for (const [k, v] of Object.entries(parsed.fields)) ledger.fields[k] = v;
        for (const [k, v] of Object.entries(parsed.passthrough ?? {})) ledger.passthrough[k] = v;
      }
    } catch (e) { warnings.push(`PPTX_RAW decode failed: ${(e as Error).message}`); }
  }

  const core = entries.get("docProps/core.xml")?.toString("utf8") ?? "";
  const title = xmlDecode(/<dc:title>([\s\S]*?)<\/dc:title>/.exec(core)?.[1] ?? "导入的演示文稿");
  const doc = {
    format: "spower/slides", version: 1, docId: `pptx-${Date.now().toString(36)}`, title,
    ratio, size: { width, height }, theme: {
      background: "#101418", color: "#F2F0EA", accent: "#ED7D31",
      fontFamily: "DengXian, SimSun, sans-serif",
    },
    assets: {}, fonts: [], slides,
    ...(raw ? { pptxRaw: raw } : {}),
  } as unknown as PpjsDoc;
  // Restore verbatim PPTX_RAW values (Casual Slides raw passthrough):
  // PPTX visual/timing semantics stay honestly graded in the ledger, while
  // editor-only data (nested groups, conditions, tokens, extended fields,
  // assets, notes, transitions) comes back byte-identical.
  const target = doc as unknown as Record<string, unknown>;
  const setByPath = (root: Record<string, unknown>, path: string, value: unknown): void => {
    const segs: Array<string | number> = [];
    for (const part of path.split(".")) {
      const m = /^([^[]+)((?:\[\d+\])+)$/.exec(part);
      if (m) {
        segs.push(m[1]);
        for (const idx of m[2].matchAll(/\[(\d+)\]/g)) segs.push(Number(idx[1]));
      } else segs.push(part);
    }
    let cur: unknown = root;
    for (let i = 0; i < segs.length - 1; i++) {
      const k = segs[i];
      if (cur === null || typeof cur !== "object") return;
      const map = cur as Record<string | number, unknown>;
      if (map[k] === undefined || typeof map[k] !== "object") map[k] = typeof segs[i + 1] === "number" ? [] : {};
      cur = map[k];
    }
    if (cur && typeof cur === "object") (cur as Record<string | number, unknown>)[segs[segs.length - 1]] = value;
  };
  for (const [key, value] of Object.entries({ ...ledger.passthrough, ...ledger.fields })) {
    setByPath(target, key, value);
  }
  return { doc: parseCanon(serializeCanon(target as unknown as PpjsDoc)), ledger: ledger.list(),
    raw: ledger.toRawBlock(), warnings };
}

// Re-export helpers for CLI/report use.
export { serializeCanon, parseCanon };
