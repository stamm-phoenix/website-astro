import type { AbstimmungDetail } from 'api/lib/abstimmung-model';
import type { ProtokollRecipient } from 'api/lib/protokolle';
import { request } from '../../connection/api';
import type { Action } from '../model';

interface MailStand { offen: number; gesendet: number; unklar: number }
interface InvitationPreview { version: string; list: ProtokollRecipient[]; eingeladen: string[] }

function addresses(value = ''): string[] {
  return value.split(/[\r\n]+/).map((part) => part.trim().toLowerCase()).filter(Boolean);
}

async function deliver(path: string, initial: MailStand): Promise<string> {
  let stand = initial;
  try {
    for (let step = 0; stand.offen > 0 && step < 300; step++) {
      const next = await request<MailStand>(`${path}/mails`, { method: 'POST' });
      if (next.offen >= stand.offen) {
        stand = next;
        break;
      }
      stand = next;
    }
  } catch {
    return 'Versand unterbrochen. Prüfe den aktuellen Stand unter „Teilnehmende“.';
  }
  if (stand.offen) return `Noch ${stand.offen} Mails offen.`;
  return stand.unklar > initial.unklar
    ? 'Versand beendet. Bei einzelnen Mails ist die Zustellung unklar.'
    : 'Versand abgeschlossen.';
}

export function voteMailActions(path: string, vote: AbstimmungDetail): Action[] {
  if (!vote.eigene || vote.geschlossen) return [];
  const recipients = vote.teilnahmen ?? [];
  const waiting = recipients.filter((person) => person.mailStatus === 'offen').length;
  const actions: Action[] = [{
    label: 'Per E-Mail einladen',
    async run() {
      const preview = await request<InvitationPreview>(`${path}/einladung`, {
        method: 'POST', body: { action: 'preview' },
      });
      const invited = new Set(preview.eingeladen.map((email) => email.toLowerCase()));
      return {
        title: 'Einladungen prüfen',
        rows: preview.list.map((person) => ({
          title: person.name || person.email,
          subtitle: person.email,
          detail: invited.has(person.email.toLowerCase()) ? 'Bereits eingeladen oder abgestimmt' : person.reasons.join(' · '),
        })),
        actions: [{
          label: 'Einladungen verschicken',
          confirm: 'Die ausgewählten Personen erhalten ihren persönlichen Abstimmungslink.',
          fields: [
            { key: 'excluded', label: 'Adressen auslassen · eine pro Zeile', multiline: true },
            { key: 'extra', label: 'Weitere Adressen · eine pro Zeile', multiline: true },
          ],
          async run(values) {
            const excluded = addresses(values.excluded);
            const extra = addresses(values.extra);
            const allowed = new Set(preview.list.map((person) => person.email.toLowerCase()));
            if (excluded.some((email) => !allowed.has(email))) throw new Error('Prüfe die Adressen, die du auslassen willst.');
            const stand = await request<MailStand>(`${path}/einladung`, {
              method: 'POST', body: { action: 'send', version: preview.version, excluded, extra },
            });
            return { title: 'Einladungen', description: await deliver(path, stand), rows: [], empty: '' };
          },
        }],
      };
    },
  }];
  if (recipients.some((person) => person.email && !person.geantwortet)) actions.push({
    label: 'An die Abstimmung erinnern',
    async run() {
      const { personen } = await request<{ personen: number }>(`${path}/erinnerung`, {
        method: 'POST', body: { action: 'preview' },
      });
      return {
        title: 'Erinnerung verschicken',
        description: personen === 1 ? '1 Person erhält eine Erinnerung.' : `${personen} Personen erhalten eine Erinnerung.`,
        rows: [],
        empty: '',
        actions: personen ? [{
          label: 'Erinnerung verschicken',
          confirm: 'Die Personen ohne Antwort erhalten eine E-Mail.',
          async run() {
            const stand = await request<MailStand>(`${path}/erinnerung`, {
              method: 'POST', body: { action: 'send' },
            });
            return { title: 'Erinnerungen', description: await deliver(path, stand), rows: [], empty: '' };
          },
        }] : [],
      };
    },
  });
  if (waiting) actions.push({
    label: 'Restliche Mails verschicken',
    confirm: `${waiting} Mails stehen noch aus.`,
    run: () => deliver(path, { offen: waiting, gesendet: 0,
      unklar: recipients.filter((person) => person.mailStatus === 'versucht').length }),
  });
  return actions;
}
