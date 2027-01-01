/**
 * v0.5.0-patch · DOM command bridge for the PowerPoint-style host chrome.
 *
 * SlideKit 0.2.0 owns the document commands (insertText / openImage /
 * insertShape / align / format / addSlide / fit / zoom). `createEditor` is
 * created with `ui.toolbar = false` so its vendor header sits hidden; this
 * bridge invokes those exact real commands from our host Ribbon / context
 * menu without touching the SlideKit package, the adapter, or the kernel.
 * Any label that cannot be found returns false → host renders a disabled
 * button with a "尚未实现" tooltip instead of a dead action.
 */

function norm(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

function findSkLabel(root: HTMLElement | null, label: string, scopeSelector?: string): HTMLElement | null {
  if (!root) return null;
  const scope = scopeSelector ? root.querySelector<HTMLElement>(scopeSelector) : root;
  if (!scope) return null;
  const targets = Array.from(scope.querySelectorAll<HTMLElement>("button, summary"));
  return targets.find((el) => norm(el.textContent) === label || norm(el.title) === label || norm(el.getAttribute("aria-label")) === label) ?? null;
}

/** Pure availability probe — never invokes the command. */
export function hasSkLabel(root: HTMLElement | null, label: string, scopeSelector?: string): boolean {
  const hit = findSkLabel(root, label, scopeSelector);
  return !!hit && !(hit as HTMLButtonElement).disabled;
}

/** Click a button/summary inside SlideKit's hidden toolbar by its exact label. */
export function clickSkLabel(root: HTMLElement | null, label: string, scopeSelector?: string): boolean {
  const hit = findSkLabel(root, label, scopeSelector);
  if (!hit || (hit as HTMLButtonElement).disabled) return false;
  hit.click();
  return true;
}

function findSkMenu(root: HTMLElement | null, menuLabel: string, itemLabel: string): { menu: HTMLDetailsElement; item: HTMLElement } | null {
  if (!root) return null;
  const menus = Array.from(root.querySelectorAll<HTMLDetailsElement>("details.sk-menu"));
  const menu = menus.find((d) => norm(d.querySelector("summary")?.textContent) === menuLabel);
  if (!menu) return null;
  const items = Array.from(menu.querySelectorAll<HTMLElement>(".sk-menu-list button"));
  const item = items.find((b) => norm(b.textContent) === itemLabel);
  if (!item) return null;
  return { menu, item };
}

/** Pure availability probe — never invokes the command. */
export function hasSkMenu(root: HTMLElement | null, menuLabel: string, itemLabel: string): boolean {
  const found = findSkMenu(root, menuLabel, itemLabel);
  return !!found && !(found.item as HTMLButtonElement).disabled;
}

/** Open a hidden SlideKit `<details class="sk-menu">` and click a menu item. */
export function clickSkMenu(root: HTMLElement | null, menuLabel: string, itemLabel: string): boolean {
  const found = findSkMenu(root, menuLabel, itemLabel);
  if (!found || (found.item as HTMLButtonElement).disabled) return false;
  found.menu.open = true;
  found.item.click();
  found.menu.open = false;
  return true;
}

/** Read SlideKit's zoom slider (percent, 10–200). */
export function readSkZoom(root: HTMLElement | null): number {
  const slider = root?.querySelector<HTMLInputElement>(".sk-zoom input[type='range']");
  return slider ? Number(slider.value) || 100 : 100;
}

/** Drive SlideKit's real setZoom via its slider `input` listener; returns applied percent. */
export function setSkZoom(root: HTMLElement | null, percent: number): number {
  const slider = root?.querySelector<HTMLInputElement>(".sk-zoom input[type='range']");
  if (!slider) return 100;
  const clamped = Math.max(10, Math.min(200, Math.round(percent / 5) * 5));
  slider.value = String(clamped);
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  return readSkZoom(root);
}

/** Click SlideKit's "适应窗口" label (fit). */
export function fitSkZoom(root: HTMLElement | null): boolean {
  return clickSkLabel(root, "100%") || !!root?.querySelector<HTMLElement>(".sk-zoom-label")?.click();
}
