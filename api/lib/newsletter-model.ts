export interface Highlight {
  /** Short name shown in bold in the GitHub Release. */
  title?: string;
  text: string;
  href?: string;
}

const sentences = new Intl.Segmenter('de', { granularity: 'sentence' });

const FORBIDDEN = /[\r\n<>@[\]`*]|https?:|www\./i;

/** Also check the committed manifest before rendering Markdown or HTML. */
export function validHighlights(value: unknown): value is Highlight[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) =>
        item &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0 &&
        [...sentences.segment(item.text)].length === 1 &&
        !FORBIDDEN.test(item.text) &&
        (item.title === undefined ||
          (typeof item.title === 'string' &&
            item.title.trim().length > 0 &&
            !FORBIDDEN.test(item.title))) &&
        (item.href === undefined ||
          (typeof item.href === 'string' &&
            /^\/leitendenbereich(?:\/[a-z0-9-]+)*\/?$/.test(item.href)))
    ) &&
    new Set(value.map((item) => item.text)).size === value.length
  );
}
