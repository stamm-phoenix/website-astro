export interface Highlight {
  text: string;
  href?: string;
}

const sentences = new Intl.Segmenter('de', { granularity: 'sentence' });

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
        !/[\r\n<>@[\]`]|https?:|www\./i.test(item.text) &&
        (item.href === undefined ||
          (typeof item.href === 'string' &&
            /^\/leitendenbereich(?:\/[a-z0-9-]+)*\/?$/.test(item.href)))
    ) &&
    new Set(value.map((item) => item.text)).size === value.length
  );
}
