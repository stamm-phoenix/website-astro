import { fromByteArray } from 'base64-js';
import { saveFile } from '../platform/files';
import type { Action } from './model';

const specialCharacters: Record<string, number> = { '€': 128, '‚': 130, '“': 147, '”': 148, '„': 132, '’': 146, '–': 150, '—': 151, '…': 133 };

function textLiteral(line: string): string {
  return [...line].map((character) => {
    const code = specialCharacters[character] ?? character.codePointAt(0) ?? 63;
    if (code > 126) return '\\' + (code <= 255 ? code : 63).toString(8).padStart(3, '0');
    return '()\\'.includes(character) ? '\\' + character : character;
  }).join('');
}

function wrapped(line: string): string[] {
  return line.split(/\r?\n/).flatMap((part) => {
    const lines: string[] = [];
    let line = part;
    while (line.length > 86) {
      const breakAt = line.lastIndexOf(' ', 86);
      const end = breakAt < 1 ? 86 : breakAt;
      lines.push(line.slice(0, end));
      line = line.slice(end).trimStart();
    }
    return [...lines, line];
  });
}

/** Builds a compact text PDF for native export without a browser. */
export function textPdf(title: string, lines: string[]): string {
  const pageLines = lines.flatMap(wrapped);
  const pages = Array.from({ length: Math.max(1, Math.ceil(pageLines.length / 46)) }, (_, index) =>
    pageLines.slice(index * 46, (index + 1) * 46));
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  pages.forEach((lines, index) => {
    const number = 4 + index * 2;
    const stream = [
      'BT /F1 17 Tf 45 796 Td',
      `(${textLiteral(title)}) Tj`,
      '/F1 10 Tf 15 TL 0 -29 Td',
      ...lines.map((line) => `(${textLiteral(line)}) Tj T*`),
      'ET',
      `BT /F1 9 Tf 45 40 Td (DPSG Stamm Phoenix | ${index + 1}/${pages.length}) Tj ET`,
    ].join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${number + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  const offsets = [0];
  let pdf = '%PDF-1.4\n';
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export function pdfAction(label: string, title: string, name: string, lines: string[]): Action {
  return {
    label,
    direct: true,
    run: async () => {
      const bytes = Uint8Array.from(textPdf(title, lines), (character) => character.charCodeAt(0));
      const safeName = name.replace(/[^\p{L}\p{N}_. -]/gu, '-').slice(0, 100);
      return await saveFile(`${safeName}.pdf`, 'application/pdf', fromByteArray(bytes))
        ? 'PDF gespeichert.' : 'Speichern abgebrochen.';
    },
  };
}
