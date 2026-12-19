import { getDb } from './db';

const WEEK = '2026-11-29';
const RECIPIENT_HASH = 'a'.repeat(64);

/** Invented historical newsletter data for previews, filled only when each table is empty. */
export async function seedPreviewNewsletter(): Promise<void> {
  const db = getDb();
  const existingIssue = await db
    .selectFrom('newsletter.issue')
    .select('week_start')
    .where('week_start', '=', WEEK)
    .top(1)
    .executeTakeFirst();
  if (!existingIssue) {
    await db
      .insertInto('newsletter.issue')
      .values({
        week_start: WEEK,
        entry_ids: '["preview-release-1"]',
        recipient_hashes: JSON.stringify([RECIPIENT_HASH]),
        status: 'complete',
        highlights: JSON.stringify([
          { text: 'Neue Funktionen im Leitendenbereich erleichtern die Planung.' },
        ]),
      })
      .execute();
  }
  const existingDelivery = await db
    .selectFrom('newsletter.delivery')
    .select('week_start')
    .where('week_start', '=', WEEK)
    .top(1)
    .executeTakeFirst();
  if (!existingDelivery) {
    await db
      .insertInto('newsletter.delivery')
      .values({ week_start: WEEK, recipient_hash: RECIPIENT_HASH, status: 'sent' })
      .execute();
  }
}
