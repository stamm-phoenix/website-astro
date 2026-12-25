/**
 * Reads the CSV files with the start data of the Essensplanung in
 * `api/migrations/seed/essensplanung` (see the README there), e.g. for the demo data.
 */

/** Reads a CSV file with a header line into objects; fields may be quoted with `"`. */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...data] = rows;
  if (!header) return [];
  return data.map((values) => {
    if (values.length !== header.length) {
      throw new Error(
        `CSV row with ${values.length} instead of ${header.length} fields: ${values.join(',')}`
      );
    }
    return Object.fromEntries(header.map((name, index) => [name, values[index]]));
  });
}
