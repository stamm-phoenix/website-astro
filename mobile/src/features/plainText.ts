import { Parser } from 'htmlparser2';

const hidden = new Set(['script', 'style', 'head', 'template', 'noscript']);
const blocks = new Set(['p', 'div', 'li', 'blockquote', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** For native text labels and editors only. Re-escape user input before saving HTML. */
export function plainHtml(html: string): string {
  const parts: string[] = [];
  let depth = 0;
  const parser = new Parser({
    onopentag(name) {
      if (hidden.has(name)) depth++;
      if (depth) return;
      if (name === 'br') parts.push('\n');
      else if (name === 'li') parts.push('• ');
    },
    ontext(text) {
      if (!depth) parts.push(text);
    },
    onclosetag(name) {
      if (hidden.has(name)) depth--;
      if (!depth && blocks.has(name)) parts.push('\n');
    },
  });
  parser.end(html);
  return parts.join('').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
