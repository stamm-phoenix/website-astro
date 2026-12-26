import { reminderClock } from './aufgaben-erinnerungen';
import { CONFIG } from './config';
import { loadLeitendenrundeRecipients } from './leitendenrunde-erinnerung';
import { leitendenrundeMailAllowed } from './leitendenrunde-erinnerung-mails';
import { mailLayout } from './mail-template';
import { escapeHtml, sendMail } from './mail';
import { dispatchNewsletter } from './newsletter-dispatch';
import { summarize } from './newsletter-highlights';
import { validHighlights, type Highlight } from './newsletter-model';
import { PRODUCTION_SITE_URL } from './public-site';

interface Entry {
  id: string;
  title: string;
  changes: (string | Highlight)[];
}

export function newsletterWeek(now: Date): string | null {
  const { day, hour } = reminderClock(now);
  return new Date(day).getUTCDay() === 0 && hour >= 18 ? day : null;
}

export function newsletterHtml(highlights: Highlight[]): string {
  if (!validHighlights(highlights)) throw new Error('Ungültige Highlights');
  const items = highlights.map(({ text, href }) => {
    const content = href
      ? `<a href="${escapeHtml(PRODUCTION_SITE_URL + href)}" style="color:#003056">${escapeHtml(text)}</a>`
      : escapeHtml(text);
    return `<li style="margin-bottom:12px">${content}</li>`;
  });
  return mailLayout(
    `<p>Hallo!</p><h2>Neu auf der Website</h2><ul style="padding-left:20px">${items.join('')}</ul><p>Gut Pfad!<br>Stamm Phoenix</p>`
  );
}

export async function runNewsletter(now: Date, entries: Entry[]): Promise<void> {
  const week = newsletterWeek(now);
  if (!week || !leitendenrundeMailAllowed()) return;
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  await dispatchNewsletter(
    week,
    [...byId.keys()],
    async (ids) => {
      return summarize(
        ids.map((id) => {
          const entry = byId.get(id);
          if (!entry) throw new Error('Neuigkeit fehlt');
          return entry;
        })
      );
    },
    async () => (await loadLeitendenrundeRecipients(new Date())).addresses,
    async (address, highlights) => {
      const { sender, mailTimeoutMs } = CONFIG.leitendenrundeReminders;
      await sendMail(
        address,
        'Neu auf der Website von Stamm Phoenix',
        newsletterHtml(highlights),
        sender,
        undefined,
        { retry: false, timeoutMs: mailTimeoutMs }
      );
    }
  );
}
