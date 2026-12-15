import type { AbrechnungSession } from '../../../api/lib/abrechnung-session';

/**
 * Changes of the entries of an Abrechnung. They live here and not in the tabs, because the
 * session belongs to the page and a tab only receives it as a prop: Svelte warns when a child
 * writes into state it does not own.
 */

/** Sets how many pieces of a Material are borrowed; the days stay as they are. */
export function setzeLeihAnzahl(session: AbrechnungSession, id: string, count: number): void {
  session.leihgebuehren[id] = { days: session.leihgebuehren[id]?.days ?? null, count };
}

/** Sets the days of a Material; `null` goes back to the days of the KJR grant. */
export function setzeLeihTage(session: AbrechnungSession, id: string, days: number | null): void {
  session.leihgebuehren[id] = { count: session.leihgebuehren[id]?.count ?? 0, days };
}

export function setzeLeihgebuehrenZurueck(session: AbrechnungSession): void {
  session.leihgebuehren = {};
}

/** Keeps a changed amount of an Einzelnachweis, or `null` to take CampFlow's amount again. */
export function setzeBetrag(session: AbrechnungSession, key: string, cent: number | null): void {
  if (cent === null) delete session.betraege[key];
  else session.betraege[key] = cent;
}

export function setzeBetraegeZurueck(session: AbrechnungSession): void {
  session.betraege = {};
}
