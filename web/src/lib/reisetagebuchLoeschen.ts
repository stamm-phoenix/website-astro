/**
 * Folds what phones and pasting change on their own: case, spaces, Unicode forms and the
 * typographic quotes, apostrophes and dashes, so `Rover's Tour` matches `Rover’s Tour`.
 */
function normalisiere(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('de');
}

/** Whether the typed text names the diary, as the confirmation before deleting it. */
export function nameStimmt(eingabe: string, titel: string): boolean {
  return normalisiere(eingabe) !== '' && normalisiere(eingabe) === normalisiere(titel);
}
