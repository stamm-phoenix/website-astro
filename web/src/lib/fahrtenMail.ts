import { findRescue } from './geretteteEingaben';
import type { RescueField } from './geretteteEingaben';
import { FAHRTEN } from './fahrtenPlan';
import type { Fahrt, FahrtPerson, FahrtPlan } from './fahrtenPlan';
import type { FahrtenMailInput } from '../../../api/lib/validation/fahrten';

/** A driver of the plan, with the directions they drive. */
export interface MailFahrer {
  person: FahrtPerson;
  fahrten: Fahrt[];
}

/** Everyone who drives on Hin- or Rückfahrt, in the order of the cars. */
export function mailFahrer(plans: Record<Fahrt, FahrtPlan>): MailFahrer[] {
  const fahrer = new Map<string, MailFahrer>();
  for (const fahrt of FAHRTEN) {
    for (const auto of plans[fahrt].autos) {
      const entry = fahrer.get(auto.fahrer.id) ?? { person: auto.fahrer, fahrten: [] };
      entry.fahrten.push(fahrt);
      fahrer.set(auto.fahrer.id, entry);
    }
  }
  return [...fahrer.values()];
}

/** The request that mails each driver their passengers; only person ids leave the browser. */
export function fahrtenMailBody(
  plans: Record<Fahrt, FahrtPlan>,
  nachricht: string,
  empfaenger?: ReadonlySet<string>
): FahrtenMailInput {
  const cars = (fahrt: Fahrt): FahrtenMailInput['fahrten'][Fahrt] =>
    plans[fahrt].autos
      .filter(({ fahrer }) => !empfaenger || empfaenger.has(fahrer.id))
      .map((auto) => ({
        fahrer: auto.fahrer.id,
        mitfahrende: auto.mitfahrende.map((person) => person.id),
      }));
  return { fahrten: { hin: cars('hin'), rueck: cars('rueck') }, nachricht: nachricht.trim() };
}

/** Joins names as „A, B und C“. */
export function namensListe(namen: string[]): string {
  if (namen.length <= 1) return namen.join('');
  return `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`;
}

const RETRY_FIELD = 'Empfänger#custom';

function parseRecipients(value: string): string[] | null {
  try {
    const ids: unknown = JSON.parse(value);
    if (ids === null) return null;
    if (Array.isArray(ids) && ids.every((id) => typeof id === 'string' && id.trim())) return ids;
  } catch {
    // An unreadable restriction must never turn a retry into a send to everyone.
  }
  return [];
}

export function fahrtenMailRescueKey(eventId: string): string {
  return `fahrten-mail:${eventId}`;
}

/** Apply the restriction before the dialog shows its send button, even if the message conflicts. */
export function rescuedMailRecipients(eventId: string, now: number): string[] | null | undefined {
  const values = findRescue(fahrtenMailRescueKey(eventId), null, now);
  if (!values) return undefined;
  const kept = values.find(({ key, kind }) => key === RETRY_FIELD && kind === 'custom');
  return kept ? parseRecipients(kept.value) : [];
}

export function mailRecipientRescueField(
  get: () => string[] | null,
  set: (value: string[] | null) => void
): RescueField {
  return {
    key: RETRY_FIELD,
    get: () => JSON.stringify(get()),
    describe: (value) => {
      const ids = parseRecipients(value);
      return ids === null ? 'Alle Fahrenden mit E-Mail' : `${ids.length} offene Empfänger`;
    },
    set: (value) => {
      set(parseRecipients(value));
      return true;
    },
  };
}
