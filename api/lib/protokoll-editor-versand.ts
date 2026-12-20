import { randomUUID } from 'node:crypto';
import {
  RecordNotFoundError,
  VersionConflictError,
  inTransaction,
  lockResource,
  toDateString,
  requireRowversion,
} from './db';
import { editorResource } from './protokoll-editor';
import { protokollPdfFileName } from './protokoll-editor-pdf';
import { deny, loadRow } from './protokoll-editor-review';

/**
 * Mailing of approved minutes written in the editor (`protokoll-editor-review.ts` holds the
 * review and the approval): the mailing is reserved before the mail goes out, so it is never sent
 * twice, and completed afterwards.
 */

/** An earlier mailing was started but not confirmed; resending needs a deliberate retry. */
export class VersandUncertainError extends Error {
  readonly statusCode = 409;

  constructor() {
    super(
      'Der letzte Versand wurde gestartet, aber nicht bestätigt. Bitte im Postfach des Absenders prüfen, ob die Mail rausging, bevor du erneut sendest.'
    );
    this.name = 'VersandUncertainError';
  }
}

/** What the mailing needs of approved minutes. */
export interface VersandQuelle {
  title: string;
  date: string;
  approvedBy: string;
  pdf: { driveId: string; itemId: string; fileName: string };
}

/**
 * Checks that the minutes can be mailed: approved, not sent yet, and without an unconfirmed
 * earlier attempt unless `retry`.
 */
export async function loadEditorVersand(id: number, retry: boolean): Promise<VersandQuelle> {
  const row = await loadRow(id);
  if (row.status === 'verschickt') deny('Das Protokoll wurde schon verschickt.');
  if (row.status !== 'freigegeben') deny('Nur freigegebene Protokolle können verschickt werden.');
  if (row.delivery_state === 'attempted' && !retry) throw new VersandUncertainError();
  if (!row.pdf_drive_id || !row.pdf_item_id) deny('Das PDF des Protokolls fehlt.');
  const date = toDateString(row.meeting_date);
  return {
    title: row.title,
    date,
    approvedBy: row.approved_by ?? '',
    pdf: {
      driveId: row.pdf_drive_id,
      itemId: row.pdf_item_id,
      fileName: row.pdf_name ?? protokollPdfFileName(date, row.title),
    },
  };
}

/**
 * Reserves the mailing before the mail goes out: the etag stops a second tab or person from
 * sending the same minutes. Returns the ID of this attempt.
 */
export async function reserveEditorVersand(
  id: number,
  input: { etag: string | undefined; retry: boolean; recipients: number },
  actor: string,
  now: Date = new Date()
): Promise<string> {
  const version = requireRowversion(input.etag);
  return inTransaction(async (trx) => {
    await lockResource(trx, editorResource(id));
    const row = await trx
      .selectFrom('protokoll.protokoll')
      .select(['status', 'version', 'delivery_state'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) throw new RecordNotFoundError();
    if (!row.version.equals(version)) throw new VersionConflictError();
    if (row.status !== 'freigegeben') {
      deny('Nur freigegebene Protokolle können verschickt werden.');
    }
    if (row.delivery_state === 'attempted' && !input.retry) throw new VersandUncertainError();
    const attempt = randomUUID();
    await trx
      .updateTable('protokoll.protokoll')
      .set({
        delivery_state: 'attempted',
        delivery_attempt: attempt,
        delivery_recipients: input.recipients,
        delivery_at: now,
        delivery_by: actor,
      })
      .where('id', '=', id)
      .execute();
    return attempt;
  });
}

/**
 * Completes exactly this attempt: `sent` marks the minutes as sent, `failed` (the mail was
 * refused for sure) clears the reservation. Another or finished attempt is left alone.
 */
export async function finishEditorVersand(
  id: number,
  attempt: string,
  outcome: 'sent' | 'failed',
  now: Date = new Date()
): Promise<void> {
  await inTransaction(async (trx) => {
    await lockResource(trx, editorResource(id));
    const row = await trx
      .selectFrom('protokoll.protokoll')
      .select(['delivery_state', 'delivery_attempt'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row || row.delivery_state !== 'attempted' || row.delivery_attempt !== attempt) {
      throw new VersionConflictError();
    }
    await trx
      .updateTable('protokoll.protokoll')
      .set(
        outcome === 'sent'
          ? { status: 'verschickt', delivery_state: 'sent', delivery_at: now }
          : {
              delivery_state: null,
              delivery_attempt: null,
              delivery_recipients: null,
              delivery_at: null,
              delivery_by: null,
            }
      )
      .where('id', '=', id)
      .execute();
  });
}
