/** Lower case without accents, so „Rüsthaus“ is found with „rusthaus“ and „rüst“ alike. */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function listenFilter(query: string): (text: string) => boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return (text) => {
    const value = normalize(text);
    return words.every((word) => value.includes(word));
  };
}

export interface SearchText {
  plain: string;
  expanded?: string;
}

/** Expand only real umlauts so the ue in „Steuerung“ stays literal. */
export function searchText(text: string): SearchText {
  const composed = text.normalize('NFC');
  const expanded = composed.replace(/ä/gi, 'ae').replace(/ö/gi, 'oe').replace(/ü/gi, 'ue');
  const plain = normalize(composed);
  return expanded === composed ? { plain } : { plain, expanded: normalize(expanded) };
}

export function includesWord(text: SearchText, word: string): boolean {
  return text.plain.includes(word) || (/[aou]e/.test(word) && !!text.expanded?.includes(word));
}
