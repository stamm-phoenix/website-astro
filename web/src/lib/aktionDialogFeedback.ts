interface AktionSaveFeedback {
  label: string;
  failure: string;
}

/** The retry instruction names the same action as the dialog's submit button. */
export function aktionSaveFeedback(
  hasEntry: boolean,
  hasEvent: boolean,
  linksGuess = false
): AktionSaveFeedback {
  const label = hasEntry
    ? 'Speichern'
    : linksGuess
      ? 'Verknüpfen'
      : hasEvent
        ? 'Veröffentlichen'
        : 'Aktion anlegen';
  const result = hasEntry
    ? 'gespeichert'
    : linksGuess
      ? 'verknüpft'
      : hasEvent
        ? 'veröffentlicht'
        : 'angelegt';
  return {
    label,
    failure: `Die Aktion wurde nicht ${result}. Deine Eingaben sind noch da. Tippe noch einmal auf „${label}“.`,
  };
}
