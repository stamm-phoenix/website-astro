function decompose(text: string): string {
  return text.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD');
}

/** Lower case without accents, so „Rüsthaus“ is found with „rusthaus“ and „rüst“ alike. */
export function normalize(text: string): string {
  return decompose(text).replace(/[\u0300-\u036f]/g, '');
}

export function listenFilter(query: string): (text: string) => boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return (text) => {
    const value = normalize(text);
    return words.every((word) => value.includes(word));
  };
}

/** Keep actual umlauts distinct from literal digraphs such as the ue in „Steuerung“. */
export function searchText(text: string): string {
  return decompose(text)
    .replace(/[aou]\u0308/g, (letter) => letter.normalize('NFC'))
    .replace(/[\u0300-\u036f]/g, '');
}

const SPELLINGS: Record<string, string> = {
  a: '[aä]',
  o: '[oö]',
  u: '[uü]',
  ae: '(?:ae|äe?)',
  oe: '(?:oe|öe?)',
  ue: '(?:ue|üe?)',
};

/** Match each umlaut independently, including mixed forms like „Türschloesser“. */
export function searchPattern(word: string): RegExp {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(literal.replace(/[aou]e?/g, (letters) => SPELLINGS[letters]));
}
