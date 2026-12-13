/** Folds spaces and case, so a phone's capital first letter or a double space still match. */
function normalisiere(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
}

/** Whether the typed text names the diary, as the confirmation before deleting it. */
export function nameStimmt(eingabe: string, titel: string): boolean {
  return normalisiere(eingabe) !== '' && normalisiere(eingabe) === normalisiere(titel);
}
