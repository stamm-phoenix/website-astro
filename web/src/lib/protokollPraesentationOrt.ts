/** Where in a long text the writing happens, so the presentation can keep that place centred. */
import { plainText } from '../../../api/lib/protokoll-markdown';
import type { MdBlock } from '../../../api/lib/protokoll-markdown';
import type { ProtokollInhalt } from '../../../api/lib/protokoll-editor-model';
import { parseProtokollMarkdown } from './protokollMarkdown';

/**
 * The text a reader sees, without Markdown syntax: link addresses and marks are not in it. The
 * top-level blocks are told apart by `trenner`, so splitting a paragraph is a change.
 */
function sichtbar(blocks: MdBlock[], trenner = ''): string {
  return blocks
    .map((block): string => {
      switch (block.type) {
        case 'paragraph':
        case 'heading':
          return plainText(block.children);
        case 'code':
          return block.text;
        case 'quote':
          return sichtbar(block.blocks);
        case 'list':
          return block.items.map((item) => sichtbar(item.blocks)).join('');
        case 'table':
          return [block.header, ...block.rows].flat().map(plainText).join('');
        default:
          return '';
      }
    })
    .join(trenner);
}

function textOf(inhalt: ProtokollInhalt, id: string): string | null {
  for (const punkt of inhalt.punkte) {
    const found = punkt.id === id ? punkt : punkt.unterpunkte.find((s) => s.id === id);
    if (found) return sichtbar(parseProtokollMarkdown(found.text), '\n');
  }
  return null;
}

/**
 * Where the text of item `id` changed, as a share of the visible text (0 = start, 1 = end), so
 * it fits the text on screen: the end of the changed stretch, where the cursor stands after
 * typing or pasting, or the first difference after a deletion. `null` when the visible text is
 * the same or the item is new.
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
  // Prefix and suffix never overlap, so a deleted line among equal ones lands on the first gap
  const place = text.length < old.length ? start : text.length - end;
  return text.length === 0 ? 0 : place / text.length;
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
