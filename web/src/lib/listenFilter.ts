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
