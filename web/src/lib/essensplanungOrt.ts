/**
 * How the place of a meal or dish in the plan reads for people. The IDs `1_2` (day 1, meal 2) and
 * `1_2_1` (its first dish) address things in the code and in the tests; they are never shown.
 */

/** „Tag 1, Mahlzeit 2“ for `1_2` and `1_2_1`. */
export function ortText(kennung: string): string {
  const [tag = '', mahlzeit = ''] = kennung.split('_');
  return `Tag ${tag}, Mahlzeit ${mahlzeit}`;
}

/** „Tag 1, Mittagessen“ for a meal. */
export function mahlzeitOrt(mahlzeit: { kennung: string; name: string }): string {
  return `Tag ${mahlzeit.kennung.split('_')[0]}, ${mahlzeit.name}`;
}
