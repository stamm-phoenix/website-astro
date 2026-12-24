import type { CampflowPerson } from './campflow';
import { campflowGetAll } from './campflow';
import { createExternalCopies } from './external-copy';
import {
  getCampflowPersonId,
  ICH_TIMEOUT_MS,
  innerhalb,
  ladeVerknuepfte,
  mitEigenerAnmeldung,
} from './personen';

/** How long `eigeneBeitraege` takes at most when the caller sets no earlier deadline. */
export const EIGENE_BEITRAEGE_TIMEOUT_MS = 15_000;

/** A Beitrag as `eigeneBeitraege` compares it: who pays, and the Aktion it belongs to. */
export interface BeitragZahlende {
  id: string;
  payerId: string | null;
  /** The CampFlow event of the Sammlung, null for a Mitgliedsbeitrag or a manual Sammlung. */
  eventId: string | null;
  /** In a Sammlung of Mitgliedsbeiträge (`annuity`): the payer is a person of the member list. */
  mitgliedsbeitrag: boolean;
}

/** The registrations to an Aktion as one linked person sees them, only by their IDs. */
interface Anmeldungen {
  eigene: ReadonlySet<string>;
  /** Those with an address to compare at all. */
  geprueft: ReadonlySet<string>;
}

/** Compares the registrations of an Aktion with the linked person; names and addresses go again. */
async function vergleicheAnmeldungen(key: string): Promise<Anmeldungen> {
  const [personId, eventId] = JSON.parse(key) as [string, string];
  const linked = await ladeVerknuepfte(personId, Date.now());
  // Nothing reliable to compare with, maybe because CampFlow failed: no result to keep
  if (!linked.email || linked.ungeprueft) throw new Error('No address of the linked person');
  const persons = await campflowGetAll<CampflowPerson>(
    `/lists/${encodeURIComponent(eventId)}/persons`
  );
  return {
    eigene: new Set(mitEigenerAnmeldung(linked, persons)),
    geprueft: new Set(
      persons
        .filter((p) => typeof p.primary_email === 'string' && p.primary_email.trim())
        .map((p) => p.id)
    ),
  };
}

/**
 * Per linked person and Aktion. The registration of a person hardly ever changes, and a new one
 * is found by the name until it is compared. The IDs say nothing about a person, so they may stay
 * for the week until most leaders open the start page again.
 */
const anmeldungenKopien = createExternalCopies(vergleicheAnmeldungen, {
  freshMs: 60 * 60_000,
  keepMs: 7 * 24 * 60 * 60_000,
  maxKeys: 1000,
});

/** Forgets the compared registrations (for tests). */
export function resetEigeneBeitraege(): void {
  anmeldungenKopien.forget();
}

/**
 * Which Beiträge the login has to pay or gets paid back (`GET /api/intern/beitraege/meine`), per
 * Beitrag ID: `true` for an own one, `false` for another person's. A Mitgliedsbeitrag names the
 * person of the member list as payer, so the link decides. A Beitrag of an Aktion names the
 * registration, a person of its own (`docs/personen.md`): the server compares the addresses of
 * the registrations to the Aktion, as `eigeneAnmeldungen` does. A Beitrag the server could not
 * check (no payer ID, the Aktion did not answer in time, no address of the linked person) is left
 * out, so the page decides it by the payer's ID and name. `null`, like `eigeneAnmeldungen`, when
 * there is no link to compare with. Nothing waits past `deadline` (ms since the epoch), so the
 * answer comes before the browser gives up (30 seconds for a read); a later answer of CampFlow is
 * kept for the next request.
 */
export async function eigeneBeitraege(
  login: string,
  fees: readonly BeitragZahlende[],
  deadline: number = Date.now() + EIGENE_BEITRAEGE_TIMEOUT_MS
): Promise<Record<string, boolean> | null> {
  // An older Playwright API sends no payer IDs: then only the names can tell
  if (!fees.some((fee) => fee.payerId)) return null;
  const linkTimeoutMs = Math.min(ICH_TIMEOUT_MS, deadline - Date.now());
  if (linkTimeoutMs <= 0) return null;
  // Read on every request, so a link changed in the module „Personen“ counts at once
  const personId = await innerhalb(
    getCampflowPersonId(login).catch(() => undefined),
    linkTimeoutMs
  );
  if (!personId) return null;

  const eventIds = new Set<string>();
  for (const { payerId, eventId } of fees) {
    if (payerId && payerId !== personId && eventId) eventIds.add(eventId);
  }
  const anmeldungen = new Map<string, Anmeldungen>();
  const timeoutMs = deadline - Date.now();
  if (timeoutMs > 0) {
    await innerhalb(
      Promise.all(
        [...eventIds].map(async (eventId) => {
          try {
            const kopie = anmeldungenKopien.of(JSON.stringify([personId, eventId]));
            anmeldungen.set(eventId, await kopie.read());
          } catch {
            // Without the registrations the page decides this Aktion by the names
          }
        })
      ),
      timeoutMs
    );
  }

  const ich: Record<string, boolean> = {};
  for (const fee of fees) {
    if (!fee.payerId) continue;
    if (fee.payerId === personId) ich[fee.id] = true;
    // Another person of the member list, even with the same name
    else if (fee.mitgliedsbeitrag) ich[fee.id] = false;
    else if (fee.eventId) {
      const liste = anmeldungen.get(fee.eventId);
      // A registration without an address, or not in the list, cannot be compared
      if (liste?.eigene.has(fee.payerId)) ich[fee.id] = true;
      else if (liste?.geprueft.has(fee.payerId)) ich[fee.id] = false;
    }
  }
  return ich;
}
