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
import { buildElementXml, emu, fontSizeFromSz, gradFillXml, nsP, nsR, rgb,
  parseDataUri, textBodyXml, unitsFromEmu, PT_PER_UNIT } from "./ooxml";
import { buildSlideTimingXml, parseSlideTimingXml } from "./timing";

const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_OFFICE = `${nsR}/officeDocument`;
const REL_SLIDE = `${nsR}/slide`;
const REL_IMAGE = `${nsR}/image`;
const REL_SLIDE_LAYOUT = `${nsR}/slideLayout`;
const REL_SLIDE_MASTER = `${nsR}/slideMaster`;
const REL_NOTES_SLIDE = `${nsR}/notesSlide`;
const REL_NOTES_MASTER = `${nsR}/notesMaster`;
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
    "/ppt/notesMasters/notesMaster1.xml": "application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml",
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
    } else if (/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)) {
      overrides[`/${name}`] = "application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml";
    } else if (/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name) && name !== "ppt/slideLayouts/slideLayout1.xml") {
      overrides[`/${name}`] = "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml";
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

const SLIDE_LAYOUT_XML = xmlDecl +
  `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:r="${nsR}" xmlns:p="${nsP}" type="blank" preserve="1">` +
  `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
  `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

/** Build a minimal, PowerPoint-openable .pptx from .ppjs. */
export function ppjsToPptx(doc: PpjsDoc, extraLedger?: FidelityLedger, zipMethod: 0 | 8 = 8): PptxExportResult {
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
  // v0.7.0: doc-level masters / footer / playback (verbatim passthrough + native hints).
  if (doc.masters !== undefined) ledger.passthroughField("masters", doc.masters);
  if (doc.footer !== undefined) ledger.passthroughField("footer", doc.footer);
  if (doc.playback !== undefined) ledger.passthroughField("playback", doc.playback);
  const masters = Array.isArray(doc.masters) ? doc.masters : [];
  const master0 = masters[0] as { background?: string; layouts?: Array<{ id: string; name: string; background?: string }> } | undefined;
  const layouts = master0?.layouts ?? [];
  const layoutPartOf = new Map<string, string>();
  layouts.forEach((l, li) => layoutPartOf.set(l.id, `slideLayout${li + 1}.xml`));
  if (masters.length > 1) {
    ledger.add("APPROX_MULTI_MASTER", "approximated", "masters",
      "first master exported natively; additional masters preserved verbatim in PPTX_RAW");
  }
  const footerSpec = doc.footer as { showDate?: boolean; showNumber?: boolean; text?: string; date?: string } | undefined;
  if (footerSpec) {
    ledger.add("NATIVE_FOOTER_VISIBILITY", "carried", "footer",
      "footer date/number visibility → <p:hf> on slideMaster1.xml");
    if (footerSpec.text !== undefined) ledger.preserveField("footer.text", footerSpec.text,
      "DROP_FOOTER_TEXT", "custom footer text preserved verbatim in PPTX_RAW");
    if (footerSpec.date !== undefined) ledger.preserveField("footer.date", footerSpec.date,
      "DROP_FOOTER_DATE", "custom footer date preserved verbatim in PPTX_RAW");
  }
  if (doc.playback?.loop !== undefined) {
    ledger.add("NATIVE_LOOP", "carried", "playback.loop", "playback.loop → <p:showPr loop>");
  }
  // v0.7.0: internal slide-link relationships (element link + inline <a href="#id">).
  const slideIdToNo = new Map<string, number>();
  slides.forEach((s: Slide, i: number) => slideIdToNo.set(s.id, i + 1));
  const linkTargetsOf = (slide: Slide): string[] => {
    const out: string[] = [];
    for (const el of (slide.elements ?? []) as unknown as Array<Record<string, unknown>>) {
      const sid = el.link && typeof el.link === "object" ? String((el.link as { slideId?: unknown }).slideId ?? "") : "";
      if (sid && slideIdToNo.has(sid)) out.push(sid);
      const html = String(el.html ?? "");
      for (const m of html.matchAll(/href="#([^"]+)"/g)) {
        if (slideIdToNo.has(m[1])) out.push(m[1]);
      }
      if (Array.isArray(el.elements)) {
        for (const child of el.elements as Array<Record<string, unknown>>) {
          const csid = child.link && typeof child.link === "object" ? String((child.link as { slideId?: unknown }).slideId ?? "") : "";
          if (csid && slideIdToNo.has(csid)) out.push(csid);
        }
      }
    }
    return [...new Set(out)];
  };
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

    const layoutPart = (slide.layoutId && layoutPartOf.get(slide.layoutId)) ?? "slideLayout1.xml";
    if (slide.layoutId && layoutPartOf.has(slide.layoutId)) {
      ledger.add("NATIVE_LAYOUT", "carried", `slides[${si}].layoutId`, `layoutId → ${layoutPart} relationship`);
    }
    const shapeRels: Array<{ id: string; type: string; target: string; external?: boolean }> = [
      { id: "rId1", type: REL_SLIDE_LAYOUT, target: `../slideLayouts/${layoutPart}` },
    ];
    const linkRels: Record<string, string> = {};
    for (const sid of linkTargetsOf(slide)) {
      const rid = `rIdL${Object.keys(linkRels).length + 1}`;
      linkRels[sid] = rid;
      shapeRels.push({ id: rid, type: REL_SLIDE, target: `slide${slideIdToNo.get(sid)}.xml` });
    }
    let childShapeId = 1000;
    const nextShapeId = () => childShapeId++;
    if (slide.steps !== undefined) ledger.passthroughField(`slides[${si}].steps`, slide.steps);
    if (slide.notes !== undefined) ledger.passthroughField(`slides[${si}].notes`, slide.notes);
    if (slide.transition !== undefined) ledger.passthroughField(`slides[${si}].transition`, slide.transition);
    if (slide.hidden !== undefined) ledger.passthroughField(`slides[${si}].hidden`, slide.hidden);
    if (slide.layoutId !== undefined) ledger.passthroughField(`slides[${si}].layoutId`, slide.layoutId);
    const shapes: string[] = [];
    const shapeIds = new Map<string, number>();
    let shapeId = 2;
    for (let ei = 0; ei < (slide.elements ?? []).length; ei++) {
      const el = slide.elements[ei] as unknown as Record<string, unknown>;
      const source = `slides[${si}].elements[${ei}]`;
      // Path B extended attributes (source/style/customTag) are preserved verbatim.
      for (const key of ["customTag", "source", "style", "fit", "radius", "name", "cropPreset"]) {
        if (el[key] !== undefined) {
          ledger.preserveField(`${source}.${key}`, el[key], "DROP_EXTENDED_FIELDS",
            `extended field ${key} has no PPTX semantic slot; preserved in PPTX_RAW`);
        }
      }
      if (el.hidden === true) ledger.add("NATIVE_ELEMENT_HIDDEN", "carried", source, "element.hidden → <p:cNvPr hidden='1'>");
      ledger.passthroughField(`${source}`, el);
      const ownId = shapeId++;
      const built = buildElementXml(el, ownId, ledger, source, doc.assets as Record<string, unknown> | undefined,
        { linkRels, nextShapeId });
      if (!built.xml) continue;
      shapes.push(built.xml);
      shapeIds.set(String(el.id ?? `el${ownId}`), ownId);
      built.media.forEach((m, mi) => {
        entries.set(`ppt/media/${m.name}`, m.data);
        const mediaRelId = mi === 0 ? `rId${m.shapeId}` : `rId${m.shapeId}m${mi}`;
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

    // transition + v0.7.0 advance: <p:transition advTm="ms">
    let transitionXml = "";
    const tr = slide.transition as { type?: string; durationMs?: number } | string | undefined;
    const trType = typeof tr === "string" ? tr : tr?.type;
    const advMs = Math.max(0, Math.round(Number((slide.advance as { afterMs?: number } | undefined)?.afterMs ?? 0)));
    const advAttr = advMs > 0 ? ` advTm="${advMs}"` : "";
    if (advMs > 0) ledger.add("NATIVE_ADVANCE", "carried", `slides[${si}].advance`, "advance.afterMs → <p:transition advTm>");
    if (trType === "morph") {
      transitionXml = `<p:transition${advAttr} xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:morph option="byObject"/></p:transition>`;
      ledger.add("APPROX_MORPH", "approximated", `slides[${si}].transition`,
        "mapped to <p14:morph option=\"byObject\"/>; smooth morph requires PowerPoint 2019+");
    } else if (trType === "fade") {
      transitionXml = `<p:transition spd="med"${advAttr}><p:fade/></p:transition>`;
      ledger.add("NATIVE_TRANSITION", "carried", `slides[${si}].transition`, "fade → <p:fade/>");
    } else if (advAttr) {
      transitionXml = `<p:transition${advAttr}/>`;
    }

    // v0.7.0 native notesSlide part
    if (typeof slide.notes === "string" && slide.notes.length > 0) {
      const notesPath = `ppt/notesSlides/notesSlide${slideNo}.xml`;
      entries.set(notesPath, Buffer.from(xmlDecl +
        `<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${nsR}" xmlns:p="${nsP}">` +
        `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
        `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
        `<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>` +
        `<p:txBody>${textBodyXml(slide.notes, { fontSize: 24 })}</p:txBody></p:sp></p:spTree></p:cSld>` +
        `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, "utf8"));
      entries.set(`ppt/notesSlides/_rels/notesSlide${slideNo}.xml.rels`, Buffer.from(relsXml([
        { id: "rId1", type: REL_SLIDE, target: `../slides/slide${slideNo}.xml` },
        { id: "rId2", type: REL_NOTES_MASTER, target: "../notesMasters/notesMaster1.xml" },
      ]), "utf8"));
      shapeRels.push({ id: "rIdNotes", type: REL_NOTES_SLIDE, target: `../notesSlides/notesSlide${slideNo}.xml` });
      ledger.add("NATIVE_NOTES", "carried", `slides[${si}].notes`, "notes → ppt/notesSlides/notesSlideN.xml");
    }
    if (slide.hidden === true) ledger.add("NATIVE_HIDDEN", "carried", `slides[${si}].hidden`, "hidden → <p:sld show='0'>");

    // <p:timing> (Step 3): merge-safe; preserves existing slide XML timing if any.
    const timingXml = buildSlideTimingXml(slide, si, ledger, doc.motionTokens, doc.motionFacts, doc.motionSeed, shapeIds);

    // v0.7.0 background: solid / gradient / image (native OOXML <p:bg>)
    let bg = "";
    const bgImg = slide.backgroundImage as { src?: string; fit?: string; opacity?: number } | undefined;
    const bgGrad = slide.backgroundGradient as { stops?: Array<{ at: number; color: string }>; angle?: number } | undefined;
    const assetSrc = (v: string): string => {
      const m = /^asset:(.+)$/.exec(v);
      if (!m) return v;
      const hit = (doc.assets as Record<string, unknown> | undefined)?.[m[1]];
      return typeof hit === "string" ? hit : "";
    };
    // OOXML <p:bg> holds exactly one fill. When a gradient or image background
    // wins, keep the original solid background verbatim in PPTX_RAW so the
    // editor's four-surface fallback survives round trip without silent drop.
    const preserveSolidBg = () => {
      if (typeof slide.background === "string") {
        ledger.preserveField(`slides[${si}].background`, slide.background,
          "DROP_BG_SOLID_OVERRIDDEN", "solid background overridden by gradient/image <p:bg>; preserved in PPTX_RAW");
      }
    };
    if (bgGrad && Array.isArray(bgGrad.stops) && bgGrad.stops.length >= 2) {
      bg = `<p:bg><p:bgPr>${gradFillXml(bgGrad)}<a:effectLst/></p:bgPr></p:bg>`;
      ledger.add("NATIVE_BG_GRADIENT", "carried", `slides[${si}].backgroundGradient`, "backgroundGradient → <p:bg><a:gradFill>");
      preserveSolidBg();
    } else if (bgImg?.src) {
      const parsed = parseDataUri(assetSrc(bgImg.src));
      if (parsed) {
        const mName = `bg-${slideNo}.${parsed.ext}`;
        entries.set(`ppt/media/${mName}`, parsed.data);
        shapeRels.push({ id: "rIdBG", type: REL_IMAGE, target: `../media/${mName}` });
        bg = `<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rIdBG"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>`;
        ledger.add("NATIVE_BG_IMAGE", "carried", `slides[${si}].backgroundImage`, "backgroundImage → <p:bg><a:blipFill>");
        for (const k of ["fit", "opacity"] as const) {
          if (bgImg[k] !== undefined) ledger.preserveField(`slides[${si}].backgroundImage.${k}`, bgImg[k],
            "DROP_BG_IMAGE_FIT", `backgroundImage.${k} has no direct <p:bg> slot; preserved in PPTX_RAW`);
        }
        preserveSolidBg();
      }
    } else if (typeof slide.background === "string") {
      bg = `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${rgb(slide.background, "101418")}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`;
    }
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
  const hfXml = footerSpec
    ? `<p:hf${footerSpec.showNumber ? ' sldNum="1"' : ""}${footerSpec.showDate ? ' dt="1"' : ""}${footerSpec.text ? ' ftr="1"' : ""}/>`
    : "";
  const masterBg = rgb(master0?.background ?? doc.theme?.background, "101418");
  const layoutIdLst = layouts.length
    ? layouts.map((_l, li) => `<p:sldLayoutId id="${2147483649 + li}" r:id="rId${li + 1}"/>`).join("")
    : '<p:sldLayoutId id="2147483649" r:id="rId1"/>';
  entries.set("ppt/slideMasters/slideMaster1.xml", Buffer.from(xmlDecl +
    `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:r="${nsR}" xmlns:p="${nsP}">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${masterBg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
    `<p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" ` +
    `accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst>${layoutIdLst}</p:sldLayoutIdLst>${hfXml}</p:sldMaster>`, "utf8"));
  const masterRels: Array<{ id: string; type: string; target: string }> = [];
  if (layouts.length) layouts.forEach((_l, li) => masterRels.push({ id: `rId${li + 1}`, type: REL_SLIDE_LAYOUT, target: `../slideLayouts/slideLayout${li + 1}.xml` }));
  else masterRels.push({ id: "rId1", type: REL_SLIDE_LAYOUT, target: "../slideLayouts/slideLayout1.xml" });
  masterRels.push({ id: `rId${layouts.length + 1}`, type: REL_THEME, target: "../theme/theme1.xml" });
  entries.set("ppt/slideMasters/_rels/slideMaster1.xml.rels", Buffer.from(relsXml(masterRels), "utf8"));
  if (layouts.length) {
    layouts.forEach((l, li) => {
      const lBg = l.background ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${rgb(l.background, "101418")}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : "";
      entries.set(`ppt/slideLayouts/slideLayout${li + 1}.xml`, Buffer.from(xmlDecl +
        `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
        `xmlns:r="${nsR}" xmlns:p="${nsP}" type="blank" preserve="1">` +
        `<p:cSld name="${xmlAttrEscape(l.name)}">${lBg}<p:spTree>` +
        `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
        `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, "utf8"));
      entries.set(`ppt/slideLayouts/_rels/slideLayout${li + 1}.xml.rels`, Buffer.from(relsXml([
        { id: "rId1", type: REL_SLIDE_MASTER, target: "../slideMasters/slideMaster1.xml" },
      ]), "utf8"));
    });
  } else {
    entries.set("ppt/slideLayouts/slideLayout1.xml", Buffer.from(SLIDE_LAYOUT_XML, "utf8"));
    entries.set("ppt/slideLayouts/_rels/slideLayout1.xml.rels", Buffer.from(relsXml([
      { id: "rId1", type: REL_SLIDE_MASTER, target: "../slideMasters/slideMaster1.xml" },
    ]), "utf8"));
  }
  entries.set("ppt/notesMasters/notesMaster1.xml", Buffer.from(xmlDecl +
    `<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${nsR}" xmlns:p="${nsP}">` +
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>` +
    `<p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" ` +
    `accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:notesStyle><a:lvl1pPr/></p:notesStyle></p:notesMaster>`, "utf8"));
  entries.set("ppt/notesMasters/_rels/notesMaster1.xml.rels", Buffer.from(relsXml([
    { id: "rId1", type: REL_THEME, target: "../theme/theme1.xml" },
  ]), "utf8"));
  entries.set("ppt/theme/theme1.xml", Buffer.from(THEME_XML, "utf8"));
  entries.set("ppt/presProps.xml", Buffer.from(xmlDecl +
    `<p:presentationPr xmlns:p="${nsP}">${doc.playback?.loop === true ? '<p:showPr loop="1"><p:present/></p:showPr>' : ""}</p:presentationPr>`, "utf8"));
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

  return { pptx: writeZip(entries, zipMethod), ledger: ledger.list(), raw: ledger.toRawBlock(), warnings };
}

// ---------------- import ----------------------------------------------------

function attr(tag: string, name: string): string {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? xmlDecode(m[1]) : "";
}

function stripTags(s: string): string {
  return xmlDecode(s.replace(/<[^>]+>/g, ""));
}

/** Split top-level shape children of a <p:spTree> or <p:grpSp> by tag depth. */
function splitShapeTree(tree: string): string[] {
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
  return children;
}

function ridToSlideId(rid: string, rels: Map<string, string>): string | undefined {
  const target = rels.get(rid) ?? "";
  const m = /(?:^|\/)slides\/slide(\d+)\.xml$/.exec(target) ?? /(?:^|\/)slide(\d+)\.xml$/.exec(target);
  return m ? `s${m[1]}` : undefined;
}

/** Parse a slide XML's <p:spTree> into .ppjs elements (best-effort, ledger-visible). */
function parseSlideXml(slideXml: string, si: number, rels: Map<string, string>,
  entries: ZipEntries, ledger: FidelityLedger): { slide: Slide; timing?: string; unmapped: string[] } {
  const cSld = /<p:cSld\b[^>]*>([\s\S]*?)<\/p:cSld>/.exec(slideXml);
  const body = cSld?.[1] ?? slideXml;
  const tree = /<p:spTree\b[^>]*>([\s\S]*)<\/p:spTree>/.exec(body)?.[1] ?? "";
  const bgPr = /<p:bgPr>([\s\S]*?)<\/p:bgPr>/.exec(body)?.[1] ?? "";
  const bgFillSeg = bgPr.replace(/<a:gradFill[\s\S]*?<\/a:gradFill>/g, "")
    .replace(/<a:blipFill[\s\S]*?<\/a:blipFill>/g, "");
  const bgColor = /<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(bgFillSeg)?.[1];
  const bgGradMatch = /<a:gradFill[\s\S]*?<\/a:gradFill>/.exec(bgPr)?.[0];
  const bgStops = bgGradMatch ? [...bgGradMatch.matchAll(/<a:gs pos="(\d+)"><a:srgbClr val="([0-9a-fA-F]{6})"\/><\/a:gs>/g)]
    .map((g) => ({ at: Number(g[1]) / 100000, color: `#${g[2]}` })) : [];
  const bgAng = bgGradMatch ? /<a:lin ang="(-?\d+)"/.exec(bgGradMatch)?.[1] : undefined;
  const backgroundGradient = bgStops.length >= 2
    ? { stops: bgStops, ...(bgAng ? { angle: Math.round(Number(bgAng) / 60000) } : {}) } : undefined;
  const bgBlip = /<a:blipFill[\s\S]*?<a:blip\b[^>]*\/?>/.exec(bgPr)?.[0];
  const bgTarget = bgBlip ? rels.get(attr(/<a:blip\b[^>]*\/?>/.exec(bgBlip)?.[0] ?? "", "r:embed")) : undefined;
  let backgroundImage: { src: string } | undefined;
  if (bgTarget) {
    const p = `ppt/${bgTarget.replace(/^\.\//, "").replace(/^\.\.\//, "")}`;
    const data = entries.get(p);
    const ext = p.split(".").pop()?.toLowerCase() ?? "png";
    if (data) backgroundImage = { src: `data:${ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "svg" ? "image/svg+xml" : `image/${ext}`};base64,${data.toString("base64")}` };
  }
  const advTm = Number(attr(/<p:transition\b[^>]*\/?>/.exec(slideXml)?.[0] ?? "", "advTm") || 0);
  const name = attr(/<p:cSld\b[^>]*>/.exec(slideXml)?.[0] ?? "", "name");
  const hidden = /<p:sld\b[^>]*\bshow="0"/.test(slideXml);
  const transition = /<p14:morph\b/.test(slideXml) ? { type: "morph" }
    : /<p:fade\b/.test(slideXml) ? { type: "fade" } : undefined;
  const timing = /<p:timing>[\s\S]*?<\/p:timing>/.exec(slideXml)?.[0];

  const elements: PpjsElement[] = [];
  const unmapped: string[] = [];
  const children = splitShapeTree(tree);

  const parseChild = (child: string, source: string): PpjsElement | undefined => {
    const kind = /^<p:(sp|pic|graphicFrame|grpSp|cxnSp)\b/.exec(child)?.[1];
    const cNvPr = /<p:cNvPr\b[^>]*?(?:\/>|>([\s\S]*?)<\/p:cNvPr>)/.exec(child)?.[0] ?? "";
    const id = attr(cNvPr, "name") || attr(cNvPr, "id") || `el${elements.length + 1}`;
    const linkId = ridToSlideId(attr(/<a:hlinkClick\b[^>]*\/?>/.exec(cNvPr)?.[0] ?? "", "r:id"), rels);
    const elHidden = /\bhidden="1"/.test(cNvPr);
    const off = /<a:off\b[^>]*\/?>/.exec(child)?.[0] ?? "";
    const ext = /<a:ext\b[^>]*\/?>/.exec(child)?.[0] ?? "";
    const x = unitsFromEmu(Number(attr(off, "x") || 0));
    const y = unitsFromEmu(Number(attr(off, "y") || 0));
    const w = unitsFromEmu(Number(attr(ext, "cx") || 0));
    const h = unitsFromEmu(Number(attr(ext, "cy") || 0));
    const rotVal = Number(attr(/<a:xfrm\b[^>]*>/.exec(child)?.[0] ?? "", "rot") || 0) / 60000;
    const rotation = rotVal ? Math.round(rotVal * 100) / 100 : 0;
    const base = { id, x, y, w, h, ...(rotation ? { rotation } : {}),
      ...(linkId ? { link: { slideId: linkId } } : {}), ...(elHidden ? { hidden: true } : {}) };

    if (kind === "sp") {
      const prst = attr(/<a:prstGeom\b[^>]*>/.exec(child)?.[0] ?? "", "prst");
      const spPr = /<p:spPr>([\s\S]*?)<\/p:spPr>/.exec(child)?.[1] ?? "";
      const bodyPr = /<p:txBody>([\s\S]*?)<\/p:txBody>/.exec(child)?.[1] ?? "";
      const textRuns = [...bodyPr.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)];
      const html = textRuns.map((r) => {
        const rPr = /<a:rPr\b[^>]*>/.exec(r[1])?.[0] ?? "";
        let t = xmlEscape(stripTags(/<a:t>([\s\S]*?)<\/a:t>/.exec(r[1])?.[1] ?? ""));
        if (/\bb="1"/.test(rPr)) t = `<b>${t}</b>`;
        if (/\bi="1"/.test(rPr)) t = `<i>${t}</i>`;
        if (/\bu="sng"/.test(rPr)) t = `<u>${t}</u>`;
        if (/\bstrike="sngStrike"/.test(rPr)) t = `<s>${t}</s>`;
        const hlink = /<a:hlinkClick\b[^>]*\/?>/.exec(rPr)?.[0] ?? "";
        const hsid = hlink ? ridToSlideId(attr(hlink, "r:id"), rels) : undefined;
        if (hsid) t = `<a href="#${hsid}">${t}</a>`;
        return t;
      }).join("");
      const color = /<a:rPr\b[^>]*>[\s\S]*?<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(bodyPr)?.[1];
      const sz = Number(attr(/<a:rPr\b[^>]*>/.exec(bodyPr)?.[0] ?? "", "sz") || 0);
      const pPr = /<a:pPr\b[^>]*\/?>/.exec(bodyPr)?.[0] ?? "";
      const algn = attr(pPr, "algn");
      const marL = Number(attr(pPr, "marL") || 0);
      const spcBef = /<a:spcBef><a:spcPts val="(\d+)"\/>/.exec(bodyPr)?.[1];
      const spcAft = /<a:spcAft><a:spcPts val="(\d+)"\/>/.exec(bodyPr)?.[1];
      const buChar = /<a:buChar\b/.test(bodyPr);
      const buAuto = /<a:buAutoNum\b[^>]*\/?>/.exec(bodyPr)?.[0] ?? "";
      const startAt = buAuto ? attr(buAuto, "startAt") : "";
      const extras = {
        ...(marL ? { indent: unitsFromEmu(marL) } : {}),
        ...(spcBef ? { spaceBefore: Number(spcBef) / (PT_PER_UNIT * 100) } : {}),
        ...(spcAft ? { spaceAfter: Number(spcAft) / (PT_PER_UNIT * 100) } : {}),
        ...(buChar ? { list: { type: "bullet" } }
          : buAuto ? { list: { type: "number", ...(startAt ? { start: Number(startAt) } : {}) } } : {}),
        ...(/<a:normAutofit\b/.test(bodyPr) ? { autofit: "shrink" } : {}),
      };
      if (html || !["rect", "ellipse", "line"].includes(prst)) {
        ledger.add("NATIVE_TEXT", "carried", source, "<p:sp><p:txBody> → text");
        return {
          ...base, type: "text", html: html || "",
          ...(sz ? { fontSize: fontSizeFromSz(sz) } : {}),
          ...(color ? { color: `#${color}` } : {}),
          ...(algn === "ctr" ? { align: "center" } : algn === "r" ? { align: "right" } : {}),
          ...extras,
        } as unknown as PpjsElement;
      } else {
        const fillSeg = /<\/a:prstGeom>([\s\S]*?)(?:<a:ln\b|$)/.exec(spPr)?.[1] ?? "";
        const lnSeg = /<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/.exec(spPr)?.[0] ?? "";
        const fill = /<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(fillSeg)?.[1];
        const stroke = /<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(lnSeg)?.[1];
        const gs = [...fillSeg.matchAll(/<a:gs pos="(\d+)"><a:srgbClr val="([0-9a-fA-F]{6})"\/><\/a:gs>/g)]
          .map((g) => ({ at: Number(g[1]) / 100000, color: `#${g[2]}` }));
        const linAng = /<a:lin ang="(-?\d+)"/.exec(fillSeg)?.[1];
        const dashVal = /<a:prstDash val="([^"]+)"/.exec(lnSeg)?.[1];
        const head = /<a:headEnd\b/.test(lnSeg), tail = /<a:tailEnd\b/.test(lnSeg);
        ledger.add("NATIVE_SHAPE", "carried", source, `<a:prstGeom prst="${prst}"> → shape`);
        return {
          ...base, type: "shape", shape: prst === "ellipse" ? "ellipse" : prst === "line" ? "line" : "rect",
          ...(fill ? { fill: `#${fill}` } : {}),
          ...(stroke ? { stroke: `#${stroke}` } : {}),
          ...(gs.length >= 2 ? { fillGradient: { stops: gs, ...(linAng ? { angle: Math.round(Number(linAng) / 60000) } : {}) } } : {}),
          ...(dashVal === "dash" ? { strokeDash: "dash" } : dashVal === "sysDot" ? { strokeDash: "dot" }
            : dashVal === "lgDash" ? { strokeDash: "longDash" } : {}),
          ...(head && tail ? { arrowHead: "both" } : tail ? { arrowHead: "end" } : {}),
        } as unknown as PpjsElement;
      }
    } else if (kind === "pic") {
      const embed = attr(/<a:blip\b[^>]*\/?>/.exec(child)?.[0] ?? "", "r:embed");
      const link = attr(/<a:(videoFile|audioFile)\b[^>]*\/?>/.exec(child)?.[0] ?? "", "r:link");
      const target = rels.get(link || embed);
      const ext = target ? target.split(".").pop()?.toLowerCase() ?? "" : "";
      const data = target ? entries.get(`ppt/${target.replace(/^\.\//, "")}`) ?? entries.get(target) : undefined;
      const dataUri = data ? `data:${ext === "svg" ? "image/svg+xml" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "mp4" ? "video/mp4" : "application/octet-stream"};base64,${data.toString("base64")}` : "";
      const srcRect = /<a:srcRect\b([^>]*)\/?>/.exec(child)?.[1] ?? "";
      const crop = srcRect ? {
        ...(attr(srcRect, "l") ? { left: Number(attr(srcRect, "l")) / 100000 } : {}),
        ...(attr(srcRect, "t") ? { top: Number(attr(srcRect, "t")) / 100000 } : {}),
        ...(attr(srcRect, "r") ? { right: Number(attr(srcRect, "r")) / 100000 } : {}),
        ...(attr(srcRect, "b") ? { bottom: Number(attr(srcRect, "b")) / 100000 } : {}),
      } : {};
      if (link || ["mp4", "webm", "mp3", "m4a", "wav"].includes(ext)) {
        ledger.add("APPROX_MEDIA", "approximated", source, "media relationship → media element (flags from PPTX_RAW)");
        return { ...base, type: "media", kind: ["mp3", "m4a", "wav"].includes(ext) ? "audio" : "video",
          src: dataUri, poster: "", fit: "contain", controls: true } as unknown as PpjsElement;
      } else if (ext === "svg" || /\.svg$/i.test(target ?? "")) {
        ledger.add("APPROX_SVG", "approximated", source, "svg blip → svg element (css from PPTX_RAW)");
        return { ...base, type: "svg", markup: data?.toString("utf8") ?? "", css: "" } as unknown as PpjsElement;
      } else {
        ledger.add("NATIVE_IMAGE", "carried", source, "<p:pic><a:blip> → image data: URI");
        return { ...base, type: "image", src: dataUri, ...(Object.keys(crop).length ? { crop } : {}) } as unknown as PpjsElement;
      }
    } else if (kind === "graphicFrame") {
      const tableXml = /<a:tbl>([\s\S]*?)<\/a:tbl>/.exec(child)?.[1];
      if (tableXml) {
        const columns = [...tableXml.matchAll(/<a:gridCol w="(\d+)"/g)]
          .map((g) => ({ w: unitsFromEmu(Number(g[1])) }));
        const rows = [...tableXml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((r) => ({
          cells: [...r[1].matchAll(/<a:tc>([\s\S]*?)<\/a:tc>/g)].map((c) => {
            const tcPr = /<a:tcPr\b([^>]*)>/.exec(c[1])?.[1] ?? "";
            const span = Number(attr(tcPr, "gridSpan") || 1);
            const rowSpan = Number(attr(tcPr, "rowSpan") || 1);
            const merged = /hMerge="1"|vMerge="1"/.test(tcPr);
            const border = /<a:lnL\b[\s\S]*?<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(c[1])?.[1];
            const tcPrBody = (/<a:tcPr\b[^>]*>([\s\S]*?)<\/a:tcPr>/.exec(c[1])?.[1] ?? "")
              .replace(/<a:ln[^>]*>[\s\S]*?<\/a:ln>/g, "");
            const bg = /<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(tcPrBody)?.[1];
            return {
              html: stripTags(/<a:t>([\s\S]*?)<\/a:t>/g.exec(c[1])?.[1] ?? ""),
              ...(span > 1 ? { colSpan: span } : {}),
              ...(rowSpan > 1 ? { rowSpan: rowSpan } : {}),
              ...(merged ? { merged: true } : {}),
              ...(border ? { border: `#${border}` } : {}),
              ...(bg ? { bg: `#${bg}` } : {}),
            };
          }),
        }));
        ledger.add("NATIVE_TABLE", "carried", source, "<a:tbl> → table columns/rows");
        return { ...base, type: "table", columns, rows } as unknown as PpjsElement;
      } else {
        ledger.add("DROP_GRAPHIC_FRAME", "dropped", source, "unmapped graphicFrame preserved in PPTX_RAW");
        ledger.preserveXml(`slides[${si}].graphicFrame[${elements.length}]`, child);
        unmapped.push(child);
        return undefined;
      }
    } else if (kind === "cxnSp") {
      const xfrm = /<a:xfrm\b[^>]*>/.exec(child)?.[0] ?? "";
      const flipH = /\bflipH="1"/.test(xfrm), flipV = /\bflipV="1"/.test(xfrm);
      const lnSeg = /<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/.exec(child)?.[0] ?? "";
      const color = /<a:solidFill><a:srgbClr val="([0-9a-fA-F]{6})"/.exec(lnSeg)?.[1];
      const sw = Number(attr(/<a:ln\b[^>]*>/.exec(child)?.[0] ?? "", "w") || 0);
      const head = /<a:headEnd\b/.test(lnSeg), tail = /<a:tailEnd\b/.test(lnSeg);
      ledger.add("NATIVE_CONNECTOR", "carried", source, "<p:cxnSp> → connector");
      return {
        ...base, type: "connector",
        from: { x: flipH ? x + w : x, y: flipV ? y + h : y },
        to: { x: flipH ? x : x + w, y: flipV ? y : y + h },
        ...(head && tail ? { arrow: "both" } : tail ? { arrow: "end" } : {}),
        ...(color ? { color: `#${color}` } : {}),
        ...(sw ? { strokeWidth: unitsFromEmu(sw) } : {}),
      } as unknown as PpjsElement;
    } else if (kind === "grpSp") {
      const inner = /<p:grpSpPr>[\s\S]*?<\/p:grpSpPr>([\s\S]*)<\/p:grpSp>/.exec(child)?.[1] ?? "";
      const kids: PpjsElement[] = [];
      for (const sub of splitShapeTree(inner)) {
        const parsed = parseChild(sub, `${source}.elements[${kids.length}]`);
        if (parsed) kids.push(parsed);
      }
      ledger.add("NATIVE_GROUP", "carried", source, "<p:grpSp> → group");
      return { ...base, type: "group", elements: kids } as unknown as PpjsElement;
    } else if (kind) {
      ledger.add("DROP_UNMAPPED_SHAPE", "dropped", source, `<p:${kind}> preserved verbatim in PPTX_RAW`);
      ledger.preserveXml(`slides[${si}].${kind}[${elements.length}]`, child);
      unmapped.push(child);
      return undefined;
    }
    return undefined;
  };

  for (const child of children) {
    const source = `slides[${si}].elements[${elements.length}]`;
    const el = parseChild(child, source);
    if (el) elements.push(el);
  }

  const timingSteps = timing ? parseSlideTimingXml(timing, elements, si, ledger) : [];
  return {
    slide: {
      id: `s${si + 1}`, name: name || undefined, background: bgColor ? `#${bgColor}` : undefined,
      hidden: hidden || undefined, transition, elements,
      ...(backgroundGradient ? { backgroundGradient } : {}),
      ...(backgroundImage ? { backgroundImage } : {}),
      ...(advTm > 0 ? { advance: { afterMs: advTm } } : {}),
      ...(timingSteps.length ? { steps: timingSteps } : {}),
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
    const notesTarget = [...rels.values()].find((t) => /notesSlides\/notesSlide\d+\.xml$/.test(t));
    if (notesTarget) {
      const notesPath = `ppt/${notesTarget.replace(/^\.\//, "").replace(/^\.\.\//, "")}`;
      const notesXml = entries.get(notesPath)?.toString("utf8") ?? "";
      const bodySp = splitShapeTree(/<p:spTree>([\s\S]*?)<\/p:spTree>/.exec(notesXml)?.[1] ?? "")
        .find((c) => /<p:ph\b[^>]*\btype="body"/.test(c));
      if (bodySp) {
        const paras = [...bodySp.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
          .map((p) => [...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => xmlDecode(t[1])).join(""));
        parsed.slide.notes = paras.join("\n");
      }
    }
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
  const presProps = entries.get("ppt/presProps.xml")?.toString("utf8") ?? "";
  const loop = /<p:showPr\b[^>]*\bloop="1"/.test(presProps);
  const masterXml = entries.get("ppt/slideMasters/slideMaster1.xml")?.toString("utf8") ?? "";
  const hf = /<p:hf\b[^>]*\/?>/.exec(masterXml)?.[0];
  const footerSpec = hf ? {
    ...(/\bsldNum="1"/.test(hf) ? { showNumber: true } : {}),
    ...(/\bdt="1"/.test(hf) ? { showDate: true } : {}),
  } : undefined;
  const doc = {
    format: "spower/slides", version: 1, docId: `pptx-${Date.now().toString(36)}`, title,
    ratio, size: { width, height }, theme: {
      background: "#101418", color: "#F2F0EA", accent: "#ED7D31",
      fontFamily: "DengXian, SimSun, sans-serif",
    },
    assets: {}, fonts: [], slides,
    ...(loop ? { playback: { loop: true } } : {}),
    ...(footerSpec ? { footer: footerSpec } : {}),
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
