/**
 * Structural diff between two .ppjs documents.
 *
 * Semantics follow motionary timeline-editor / DeckForge `diff` practice:
 * id-bearing collections (slides, elements, steps) are matched by `id`;
 * anonymous collections (actions arrays) are matched by index; everything
 * else is compared as plain JSON values. Paths are exact, e.g.
 * `slides[2].steps[0].actions[1].durationMs`.
 */

export interface DiffOp {
  op: "add" | "remove" | "change";
  path: string;
  before?: unknown;
  after?: unknown;
}

const ID_KEYED = new Set(["slides", "elements", "steps"]);

export function diffDocs(a: unknown, b: unknown, rootPath = ""): DiffOp[] {
  const ops: DiffOp[] = [];
  walk(a, b, rootPath, ops);
  return ops;
}

function walk(a: unknown, b: unknown, path: string, ops: DiffOp[]): void {
  if (a === b) return;

  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr && bArr) {
    const lastSeg = path.split(".").pop() ?? "";
    if (ID_KEYED.has(lastSeg)) {
      diffByIdKeyed(a as unknown[], b as unknown[], path, ops);
    } else {
      diffByIndex(a as unknown[], b as unknown[], path, ops);
    }
    return;
  }

  const aObj = isPlainObject(a);
  const bObj = isPlainObject(b);
  if (aObj && bObj) {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
    for (const k of keys) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in ao)) ops.push({ op: "add", path: p, after: bo[k] });
      else if (!(k in bo)) ops.push({ op: "remove", path: p, before: ao[k] });
      else walk(ao[k], bo[k], p, ops);
    }
    return;
  }

  ops.push({ op: "change", path, before: a, after: b });
}

function diffByIdKeyed(aArr: unknown[], bArr: unknown[], path: string, ops: DiffOp[]): void {
  const indexOfB = new Map<string, number>();
  bArr.forEach((item, i) => {
    const id = idOf(item);
    if (id !== null && !indexOfB.has(id)) indexOfB.set(id, i);
  });
  const matchedB = new Set<number>();
  const unmatchedA = new Set<number>();

  aArr.forEach((item, i) => {
    const id = idOf(item);
    if (id !== null && indexOfB.has(id)) {
      matchedB.add(indexOfB.get(id)!);
      walk(item, bArr[indexOfB.get(id)!], `${path}[${i}]`, ops);
    } else {
      unmatchedA.add(i);
    }
  });

  aArr.forEach((item, i) => {
    if (unmatchedA.has(i)) ops.push({ op: "remove", path: `${path}[${i}]`, before: item });
  });
  bArr.forEach((item, i) => {
    if (!matchedB.has(i)) ops.push({ op: "add", path: `${path}[${i}]`, after: item });
  });
}

function diffByIndex(aArr: unknown[], bArr: unknown[], path: string, ops: DiffOp[]): void {
  const n = Math.max(aArr.length, bArr.length);
  for (let i = 0; i < n; i++) {
    if (i >= aArr.length) ops.push({ op: "add", path: `${path}[${i}]`, after: bArr[i] });
    else if (i >= bArr.length) ops.push({ op: "remove", path: `${path}[${i}]`, before: aArr[i] });
    else walk(aArr[i], bArr[i], `${path}[${i}]`, ops);
  }
}

function idOf(item: unknown): string | null {
  if (item !== null && typeof item === "object" && !Array.isArray(item)) {
    const id = (item as { id?: unknown }).id;
    if (typeof id === "string") return id;
  }
  return null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
