import { ownNames } from './belege-http';
import type { CampflowBelegListe } from './campflow-belege';
import { getCampflowPersonId } from './personen';
import { sameName } from './personen-model';
import type { ClientPrincipal } from './staff-auth';

/**
 * Per list of receipts and person, the IDs of the own Auslagen. Finding them needs the names from
 * Entra and CampFlow, which do not stay in memory for long; the IDs may, and leave it with the list.
 */
const kept = new WeakMap<CampflowBelegListe, Map<string, ReadonlySet<string>>>();

/** The IDs of the receipts in CampFlow that name the user as the one to pay back. */
export async function eigeneBelege(
  liste: CampflowBelegListe,
  principal: ClientPrincipal
): Promise<ReadonlySet<string>> {
  // Read on every request, so a link changed in the module „Personen“ counts at once
  const personId = await getCampflowPersonId(principal.userDetails);
  const key = JSON.stringify([principal.userDetails.toLowerCase(), personId ?? null]);
  const perPerson = kept.get(liste) ?? new Map<string, ReadonlySet<string>>();
  const known = perPerson.get(key);
  if (known) return known;

  const names = await ownNames(principal);
  const ids = new Set(
    liste.belege
      .filter(({ paidBy }) => paidBy && names.some((name) => sameName(name, paidBy)))
      .map((beleg) => beleg.id)
  );
  // A name is missing when Entra or CampFlow did not answer: the next request compares again
  if (names.length === (personId ? 2 : 1)) kept.set(liste, perPerson.set(key, ids));
  return ids;
}
