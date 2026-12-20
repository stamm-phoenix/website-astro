/** Where in a long text the writing happens, so the presentation can keep that place centred. */
import type { ProtokollInhalt } from '../../../api/lib/protokoll-editor-model';

function textOf(inhalt: ProtokollInhalt, id: string): string | null {
  for (const punkt of inhalt.punkte) {
    if (punkt.id === id) return punkt.text;
    const sub = punkt.unterpunkte.find((s) => s.id === id);
    if (sub) return sub.text;
  }
  return null;
}

/**
 * Where the text of item `id` changed, as a share of its length (0 = start, 1 = end): the end of
 * the changed stretch, which is where the cursor stands after typing or pasting. `null` when the
 * text is the same or the item is new.
 */
export function schreibOrt(
  before: ProtokollInhalt,
  after: ProtokollInhalt,
  id: string
): number | null {
  const old = textOf(before, id);
  const text = textOf(after, id);
  if (old === null || text === null || old === text) return null;
  const shortest = Math.min(old.length, text.length);
  let start = 0;
  while (start < shortest && old[start] === text[start]) start++;
  let end = 0;
  while (end < shortest - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  return text.length === 0 ? 0 : (text.length - end) / text.length;
}

/** The screen rectangle of the place at `ort` (0–1) in the text of `element`, or `null`. */
export function ortRechteck(element: Element, ort: number): DOMRect | null {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let total = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push(node as Text);
    total += (node as Text).length;
  }
  if (nodes.length === 0) return null;
  let rest = Math.round(Math.min(1, Math.max(0, ort)) * total);
  for (const node of nodes) {
    if (rest <= node.length) {
      const range = document.createRange();
      range.setStart(node, rest);
      range.setEnd(node, Math.min(node.length, rest + 1));
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      return rect.height > 0 ? rect : (node.parentElement?.getBoundingClientRect() ?? null);
    }
    rest -= node.length;
  }
  return null;
}
