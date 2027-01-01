/**
 * v0.6.0 Step 2/3: three-tier fidelity ledger + unmapped XML raw block.
 * Reference: CasualOffice/slides FIDELITY_TRACKER (carried / approximated /
 * dropped) and ISlideData.resources[...PPTX_RAW] verbatim passthrough;
 * Bento HTML→bento mapping ledger (stable code + source + one actionable note).
 */

export type FidelityCategory = "carried" | "approximated" | "dropped";

export interface FidelityEntry {
  code: string;
  category: FidelityCategory;
  source: string;
  explanation: string;
}

export interface PptxRawBlock {
  format: "spower/pptx-raw";
  version: 1;
  /** Original XML of any unmapped OOXML part / shape, keyed by part path. */
  unmapped: Record<string, string>;
  /** JSON-only values dropped from PPTX semantics, keyed by .ppjs source path. */
  fields: Record<string, unknown>;
  /** Verbatim original values for lossless re-import (Casual Slides PPTX_RAW paradigm). */
  passthrough: Record<string, unknown>;
  ledger: FidelityEntry[];
}

export class FidelityLedger {
  private readonly entries: FidelityEntry[] = [];
  readonly fields: Record<string, unknown> = {};
  readonly passthrough: Record<string, unknown> = {};
  readonly unmapped: Record<string, string> = {};

  add(code: string, category: FidelityCategory, source: string, explanation: string): void {
    if (!this.entries.some((e) => e.code === code && e.source === source)) {
      this.entries.push({ code, category, source, explanation });
    }
  }

  preserveField(source: string, value: unknown, code: string, explanation: string): void {
    if (value === undefined || value === null) return;
    this.fields[source] = value;
    this.add(code, "dropped", source, explanation);
  }

  passthroughField(source: string, value: unknown): void {
    if (value !== undefined) this.passthrough[source] = value;
  }

  preserveXml(part: string, xml: string): void {
    this.unmapped[part] = xml;
  }

  list(): FidelityEntry[] {
    return [...this.entries];
  }

  counts(): Record<FidelityCategory, number> {
    return {
      carried: this.entries.filter((e) => e.category === "carried").length,
      approximated: this.entries.filter((e) => e.category === "approximated").length,
      dropped: this.entries.filter((e) => e.category === "dropped").length,
    };
  }

  toRawBlock(): PptxRawBlock {
    return {
      format: "spower/pptx-raw",
      version: 1,
      unmapped: { ...this.unmapped },
      fields: { ...this.fields },
      passthrough: { ...this.passthrough },
      ledger: this.list(),
    };
  }
}

export const RAW_CUSTOM_PROPERTY = "SPOWER_PPTX_RAW";

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function xmlAttrEscape(s: string): string {
  return xmlEscape(s).replace(/\r/g, "&#13;").replace(/\n/g, "&#10;");
}

export function xmlDecode(s: string): string {
  return s
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}
