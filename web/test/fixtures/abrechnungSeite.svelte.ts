import { fetchAbrechnung, halteAbrechnungAktuell } from '../../src/lib/abrechnungStore.svelte';

/**
 * The part of `AbrechnungDetail.svelte` that loads and watches the chosen Kostenstelle, in a real
 * effect; `app/test/abrechnung-konto.test.ts` compares the effect with the one of the component.
 */
export function oeffneAbrechnung(eventId: string, zuerst: string) {
  let kostenstelle = $state(zuerst);
  let laeufe = 0;
  const schliesse = $effect.root(() => {
    $effect(() => {
      laeufe++;
      return eventId ? halteAbrechnungAktuell(eventId, kostenstelle) : undefined;
    });
  });
  void fetchAbrechnung(eventId, kostenstelle);
  return {
    /** How often the effect ran. */
    laeufe: (): number => laeufe,
    waehle(value: string): void {
      kostenstelle = value;
      void fetchAbrechnung(eventId, value);
    },
    schliesse,
  };
}
