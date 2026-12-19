import { createHash, randomUUID } from 'node:crypto';
import { getDb, inTransaction, lockResource } from './db';
import type { Selectable } from 'kysely';
import type { NewsletterDeliveryTable, NewsletterIssueTable } from './db-schema-newsletter';
import { reminderFailureOutcome } from './aufgaben-erinnerungen';
import type { Highlight } from './newsletter-model';
import { validHighlights } from './newsletter-model';

const GENERATION_STALE_MS = 10 * 60_000;
const DELIVERY_STALE_MS = 10 * 60_000;
const RETRY_DELAY_MS = 15 * 60_000;

interface CurrentRecipient {
  hash: string;
  address: string;
}

type DispatchIssue = Selectable<NewsletterIssueTable>;

function assertSunday(week: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error('Newsletter week must be YYYY-MM-DD');
  const date = new Date(`${week}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== week ||
    date.getUTCDay() !== 0
  ) {
    throw new Error('Newsletter week must be a Sunday');
  }
}

function strings(value: string | null, label: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? 'null');
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string'))
      throw new Error();
    return parsed;
  } catch {
    throw new Error(`Stored newsletter ${label} is invalid`);
  }
}

function currentRecipients(addresses: string[]): CurrentRecipient[] {
  const byHash = new Map<string, CurrentRecipient>();
  for (const address of addresses) {
    const normalized = address.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) continue;
    const hash = createHash('sha256').update(normalized).digest('hex');
    byHash.set(hash, { hash, address: normalized });
  }
  return [...byHash.values()].sort((a, b) => a.hash.localeCompare(b.hash));
}

function messageStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const candidate = error as { statusCode?: unknown; status?: unknown };
  const status = candidate.statusCode ?? candidate.status;
  return typeof status === 'number' ? status : undefined;
}

async function getIssue(week: string): Promise<DispatchIssue> {
  const row = await getDb()
    .selectFrom('newsletter.issue')
    .selectAll()
    .where('week_start', '=', week)
    .executeTakeFirst();
  if (!row) throw new Error(`Newsletter issue ${week} disappeared`);
  return row;
}

async function freezeIssue(week: string, availableIds: string[]): Promise<DispatchIssue> {
  return inTransaction(async (trx) => {
    await lockResource(trx, 'newsletter:snapshot');
    await lockResource(trx, `newsletter:week:${week}`);
    const current = await trx
      .selectFrom('newsletter.issue')
      .selectAll()
      .where('week_start', '=', week)
      .executeTakeFirst();
    if (current) return current;

    const previous = await trx
      .selectFrom('newsletter.issue')
      .select(['entry_ids', 'status'])
      .where('week_start', '<', week)
      .execute();
    // No mail was sent for an issue that never reached ready. Include its still-live
    // entries in this week's summary, even after a crash or a CampFlow outage.
    const covered = new Set(
      previous
        .filter((row) => row.status === 'ready' || row.status === 'complete')
        .flatMap((row) => strings(row.entry_ids, 'entry IDs'))
    );
    const frozen = [...new Set(availableIds)].filter((id) => !covered.has(id));
    const issue = await trx
      .insertInto('newsletter.issue')
      .values({
        week_start: week,
        entry_ids: JSON.stringify(frozen),
        recipient_hashes: null,
        status: frozen.length ? 'frozen' : 'empty',
        highlights: null,
        generation_attempt: null,
        generation_attempted_at: null,
      })
      .outputAll('inserted')
      .executeTakeFirstOrThrow();
    if (previous.length) {
      await trx
        .updateTable('newsletter.issue')
        .set({ status: 'superseded', updated_at: new Date().toISOString() })
        .where('week_start', '<', week)
        .where('status', 'in', ['generation_failed', 'generating', 'frozen'])
        .execute();
    }
    return issue;
  });
}

async function freezeRecipients(week: string, recipients: CurrentRecipient[]): Promise<void> {
  await inTransaction(async (trx) => {
    await lockResource(trx, `newsletter:week:${week}`);
    const row = await trx
      .selectFrom('newsletter.issue')
      .select('recipient_hashes')
      .where('week_start', '=', week)
      .executeTakeFirstOrThrow();
    if (row.recipient_hashes === null) {
      await trx
        .updateTable('newsletter.issue')
        .set({
          recipient_hashes: JSON.stringify(recipients.map(({ hash }) => hash)),
          updated_at: new Date().toISOString(),
        })
        .where('week_start', '=', week)
        .where('recipient_hashes', 'is', null)
        .execute();
    }
  });
}

async function claimGeneration(week: string): Promise<string | null> {
  const attempt = randomUUID();
  return inTransaction(async (trx) => {
    await lockResource(trx, `newsletter:week:${week}`);
    const row = await trx
      .selectFrom('newsletter.issue')
      .selectAll()
      .where('week_start', '=', week)
      .executeTakeFirstOrThrow();
    if (
      row.status === 'empty' ||
      row.status === 'ready' ||
      row.status === 'complete' ||
      row.status === 'superseded'
    )
      return null;
    if (
      row.status === 'generating' &&
      row.generation_attempted_at &&
      Date.now() - row.generation_attempted_at.getTime() < GENERATION_STALE_MS
    )
      return null;
    await trx
      .updateTable('newsletter.issue')
      .set({
        status: 'generating',
        generation_attempt: attempt,
        generation_attempted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .where('week_start', '=', week)
      .execute();
    return attempt;
  });
}

async function generateHighlights(
  week: string,
  attempt: string,
  ids: string[],
  generate: (ids: string[]) => Promise<Highlight[]>
): Promise<void> {
  try {
    const highlights = await generate(ids);
    if (!validHighlights(highlights)) throw new Error('Newsletter highlights are invalid or empty');
    await inTransaction(async (trx) => {
      await lockResource(trx, `newsletter:week:${week}`);
      await trx
        .updateTable('newsletter.issue')
        .set({
          status: 'ready',
          highlights: JSON.stringify(highlights),
          generation_attempt: null,
          generation_attempted_at: null,
          updated_at: new Date().toISOString(),
        })
        .where('week_start', '=', week)
        .where('generation_attempt', '=', attempt)
        .where('status', '=', 'generating')
        .execute();
    });
  } catch (error) {
    await inTransaction(async (trx) => {
      await lockResource(trx, `newsletter:week:${week}`);
      await trx
        .updateTable('newsletter.issue')
        .set({
          status: 'generation_failed',
          generation_attempt: null,
          generation_attempted_at: null,
          updated_at: new Date().toISOString(),
        })
        .where('week_start', '=', week)
        .where('generation_attempt', '=', attempt)
        .where('status', '=', 'generating')
        .execute();
    });
    throw error;
  }
}

async function claimDelivery(week: string, hash: string): Promise<boolean> {
  return inTransaction(async (trx) => {
    await lockResource(trx, `newsletter:delivery:${week}:${hash}`);
    const existing = await trx
      .selectFrom('newsletter.delivery')
      .selectAll()
      .where('week_start', '=', week)
      .where('recipient_hash', '=', hash)
      .executeTakeFirst();
    const now = new Date();
    if (!existing) {
      await trx
        .insertInto('newsletter.delivery')
        .values({
          week_start: week,
          recipient_hash: hash,
          status: 'attempted',
          attempted_at: now.toISOString(),
          sent_at: null,
          retry_after: null,
        })
        .execute();
      return true;
    }
    if (existing.status === 'retryable' && existing.retry_after && existing.retry_after <= now) {
      await trx
        .updateTable('newsletter.delivery')
        .set({
          status: 'attempted',
          attempted_at: now.toISOString(),
          retry_after: null,
        })
        .where('week_start', '=', week)
        .where('recipient_hash', '=', hash)
        .execute();
      return true;
    }
    if (
      existing.status === 'attempted' &&
      Date.now() - existing.attempted_at.getTime() >= DELIVERY_STALE_MS
    ) {
      await trx
        .updateTable('newsletter.delivery')
        .set({ status: 'uncertain' })
        .where('week_start', '=', week)
        .where('recipient_hash', '=', hash)
        .execute();
    }
    return false;
  });
}

async function recordDeliveryFailure(week: string, hash: string, error: unknown): Promise<void> {
  const outcome = reminderFailureOutcome(messageStatus(error));
  const deliveryStatus: NewsletterDeliveryTable['status'] = outcome;
  const retryable = outcome === 'retryable';
  const retryAfter = retryable ? new Date(Date.now() + RETRY_DELAY_MS).toISOString() : null;
  await getDb()
    .updateTable('newsletter.delivery')
    .set({ status: deliveryStatus, retry_after: retryAfter })
    .where('week_start', '=', week)
    .where('recipient_hash', '=', hash)
    .where('status', '=', 'attempted')
    .execute();
}

function weekValue(value: DispatchIssue['week_start']): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

async function processIssue(
  issue: DispatchIssue,
  generate: (ids: string[]) => Promise<Highlight[]>,
  current: CurrentRecipient[],
  send: (address: string, highlights: Highlight[]) => Promise<void>
): Promise<void> {
  const week = weekValue(issue.week_start);
  const ids = strings(issue.entry_ids, 'entry IDs');
  if (
    !ids.length ||
    issue.status === 'empty' ||
    issue.status === 'complete' ||
    issue.status === 'superseded'
  )
    return;

  await freezeRecipients(week, current);
  issue = await getIssue(week);
  if (issue.status !== 'ready') {
    const attempt = await claimGeneration(week);
    if (!attempt) return;
    await generateHighlights(week, attempt, ids, generate);
    issue = await getIssue(week);
  }
  if (issue.status !== 'ready' || !issue.highlights) return;

  const frozenHashes = new Set(strings(issue.recipient_hashes, 'recipient hashes'));
  const addresses = new Map(current.map(({ hash, address }) => [hash, address]));
  const highlights: unknown = JSON.parse(issue.highlights);
  if (!validHighlights(highlights)) throw new Error('Stored newsletter highlights are invalid');
  for (const hash of frozenHashes) {
    const address = addresses.get(hash);
    if (!address || !(await claimDelivery(week, hash))) continue;
    try {
      await send(address, highlights);
      await getDb()
        .updateTable('newsletter.delivery')
        .set({ status: 'sent', sent_at: new Date().toISOString() })
        .where('week_start', '=', week)
        .where('recipient_hash', '=', hash)
        .where('status', '=', 'attempted')
        .execute();
    } catch (error) {
      await recordDeliveryFailure(week, hash, error);
    }
  }

  const pending = await getDb()
    .selectFrom('newsletter.delivery')
    .select('status')
    .where('week_start', '=', week)
    .where('status', 'in', ['attempted', 'retryable'])
    .execute();
  if (!pending.length) {
    await getDb()
      .updateTable('newsletter.issue')
      .set({ status: 'complete', updated_at: new Date().toISOString() })
      .where('week_start', '=', week)
      .where('status', '=', 'ready')
      .execute();
  }
}

/** Dispatches the immutable Sunday snapshot, safely resuming generation and per-recipient delivery. */
export async function dispatchNewsletter(
  week: string,
  availableIds: string[],
  generate: (ids: string[]) => Promise<Highlight[]>,
  recipients: () => Promise<string[]>,
  send: (address: string, highlights: Highlight[]) => Promise<void>
): Promise<void> {
  assertSunday(week);
  const currentIssue = await freezeIssue(week, availableIds);
  if (
    currentIssue.status === 'empty' ||
    currentIssue.status === 'complete' ||
    currentIssue.status === 'superseded'
  )
    return;
  const current = currentRecipients(await recipients());
  if (!current.length) throw new Error('Keine Newsletter-Empfänger gefunden');
  await processIssue(currentIssue, generate, current, send);
}
