import type { ColumnType } from 'kysely';
import type { ReadOnly, SqlDate, SqlTimeOrNull } from './db-schema-types';

type DefaultTime = ColumnType<Date, string | undefined, string>;

/** A weekly snapshot that is frozen on its first run, including weeks with no changes. */
export interface NewsletterIssueTable {
  week_start: SqlDate;
  /** JSON array of release entry IDs selected for this week's snapshot. */
  entry_ids: string;
  /** JSON array of SHA-256 recipient hashes; clear addresses are never persisted. */
  recipient_hashes: string | null;
  status:
    'frozen' | 'generating' | 'generation_failed' | 'ready' | 'empty' | 'complete' | 'superseded';
  highlights: string | null;
  generation_attempt: string | null;
  generation_attempted_at: SqlTimeOrNull;
  created_at: DefaultTime;
  updated_at: DefaultTime;
  version: ReadOnly<Buffer>;
}

/** One idempotent email attempt for one recipient of one frozen issue. */
export interface NewsletterDeliveryTable {
  week_start: SqlDate;
  recipient_hash: string;
  status: 'attempted' | 'sent' | 'uncertain' | 'failed' | 'retryable';
  attempted_at: DefaultTime;
  sent_at: SqlTimeOrNull;
  retry_after: SqlTimeOrNull;
  version: ReadOnly<Buffer>;
}
