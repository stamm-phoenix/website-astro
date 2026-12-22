import { z } from 'zod';
import {
  IMMUTABLE,
  mailboxPath,
  postfachGraph,
  text,
  type GraphAnfrage,
} from './postfach-graph-basis';
import type { InboxNachricht, MailAdresse, MailOrdner, OutlookFlag } from './postfach-model';

/**
 * The messages of the shared mailboxes as Graph gives them, and the folders that tell sent from
 * received and open from done ones. Used by the list (`postfach-posteingang.ts`) and by the
 * conversation (`postfach-graph.ts`).
 */

const addressSchema = z
  .object({
    emailAddress: z
      .object({ name: text.optional(), address: text.optional() })
      .catch({ name: '', address: '' }),
  })
  .transform(({ emailAddress }): MailAdresse => ({
    name: (emailAddress.name ?? '').trim() || (emailAddress.address ?? '').trim(),
    adresse: (emailAddress.address ?? '').trim(),
  }));
const optionalAddress = addressSchema.nullable().optional().catch(null);
const addressList = z
  .array(z.unknown())
  .catch([])
  .transform((items) =>
    items.flatMap((item) => {
      const parsed = addressSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    })
  );
const timestamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)));

const FLAGS = new Set<string>(['notFlagged', 'flagged', 'complete']);

const flagSchema = z
  .object({
    flagStatus: text.optional(),
  })
  .nullable()
  .optional()
  .catch(null);

export const listMessageSchema = z.object({
  id: z.string().min(1),
  conversationId: z.string().min(1),
  subject: z.string().nullable().catch(''),
  from: optionalAddress,
  receivedDateTime: timestamp,
  bodyPreview: text.optional(),
  hasAttachments: z.boolean().catch(false),
  importance: text.optional(),
  isDraft: z.boolean().catch(false),
  isRead: z.boolean().catch(true),
  flag: flagSchema,
  '@odata.etag': z.string().optional().catch(undefined),
  categories: z.array(z.string()).optional().catch([]),
  parentFolderId: z.string().nullable().catch(null).optional(),
  toRecipients: addressList.optional(),
});

export const fullMessageSchema = listMessageSchema.extend({
  ccRecipients: addressList.optional(),
  body: z.object({ contentType: text, content: text }).nullable().catch(null).optional(),
});

const NO_SENDER: MailAdresse = { name: 'Unbekannt', adresse: '' };

export function toInbox(
  message: z.output<typeof listMessageSchema>,
  ordner: MailOrdner = 'posteingang'
): InboxNachricht {
  return {
    id: message.id,
    konversation: message.conversationId,
    betreff: message.subject?.trim() || '(ohne Betreff)',
    von: message.from ?? NO_SENDER,
    am: new Date(message.receivedDateTime).toISOString(),
    vorschau: (message.bodyPreview ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    hatAnhang: message.hasAttachments,
    wichtig: message.importance === 'high',
    flag: (FLAGS.has(message.flag?.flagStatus ?? '')
      ? message.flag?.flagStatus
      : 'notFlagged') as OutlookFlag,
    kategorien: message.categories ?? [],
    gelesen: message.isRead,
    ordner,
    ...(message['@odata.etag'] && { etag: message['@odata.etag'] }),
  };
}

export const LIST_SELECT =
  'id,conversationId,subject,from,receivedDateTime,bodyPreview,hasAttachments,importance,isDraft,isRead,flag,categories';

/** What tells received messages in the inbox from others, too. */
export const KOPF_SELECT = `${LIST_SELECT},parentFolderId,toRecipients`;

type OrdnerName = 'sentitems' | 'inbox' | 'archive';

const folderSchema = z.object({ id: z.string().min(1) });
/** The folder IDs per mailbox; they never change. */
const ordnerIds = new Map<string, string>();

export function bekannteOrdnerId(address: string, ordner: OrdnerName): string | null {
  return ordnerIds.get(`${address}|${ordner}`) ?? null;
}

export function merkeOrdnerId(address: string, ordner: OrdnerName, id: string): void {
  ordnerIds.set(`${address}|${ordner}`, id);
}

/** Asks for the ID of a well-known folder, in the same ID format as `parentFolderId`. */
export function ordnerAnfrage(address: string, ordner: OrdnerName): GraphAnfrage {
  return {
    path: `${mailboxPath(address)}/mailFolders/${ordner}`,
    query: { $select: 'id' },
    prefer: [IMMUTABLE],
  };
}

/** Keeps the answer to `ordnerAnfrage`; null when Graph did not tell. */
export function ordnerAusAntwort(
  address: string,
  ordner: OrdnerName,
  response: unknown
): string | null {
  const parsed = folderSchema.safeParse(response);
  if (!parsed.success) return null;
  merkeOrdnerId(address, ordner, parsed.data.id);
  return parsed.data.id;
}

/**
 * The ID of a well-known folder of the mailbox; null when Graph does not tell. Without
 * „Gesendete Elemente“ every message counts as received: better read twice than never.
 */
async function ordnerId(address: string, ordner: OrdnerName): Promise<string | null> {
  const bekannt = bekannteOrdnerId(address, ordner);
  if (bekannt) return bekannt;
  const { path, query, prefer } = ordnerAnfrage(address, ordner);
  return ordnerAusAntwort(
    address,
    ordner,
    await postfachGraph.get(path, query, prefer).catch(() => null)
  );
}

/** For the tests. */
export function resetOrdnerCache(): void {
  ordnerIds.clear();
}

/** The folders that tell sent from received messages, and open from done ones. */
export interface Ordner {
  gesendet: string | null;
  posteingang: string | null;
  archiv: string | null;
}

export async function ordner(address: string): Promise<Ordner> {
  const [gesendet, posteingang, archiv] = await Promise.all([
    ordnerId(address, 'sentitems'),
    ordnerId(address, 'inbox'),
    ordnerId(address, 'archive'),
  ]);
  return { gesendet, posteingang, archiv };
}

/** Whether the mailbox has an archive to move done conversations to. */
export async function hatArchiv(address: string): Promise<boolean> {
  return (await ordnerId(address, 'archive')) !== null;
}

/** Where a message lies; unknown folders count as the inbox, as the list did before. */
export function ordnerVon(
  message: Pick<z.output<typeof listMessageSchema>, 'parentFolderId'>,
  { posteingang, archiv }: Ordner
): MailOrdner {
  if (posteingang === null || message.parentFolderId === posteingang) return 'posteingang';
  return archiv !== null && message.parentFolderId === archiv ? 'archiv' : 'anderer';
}

/**
 * Sent: in „Gesendete Elemente“, or from the mailbox itself and moved elsewhere (e.g. an
 * archived answer). A note of the forms is sent by the mailbox to itself, so it was received,
 * in the inbox or archived.
 */
export function istGesendet(
  message: Pick<z.output<typeof listMessageSchema>, 'parentFolderId' | 'toRecipients'>,
  von: MailAdresse,
  address: string,
  { gesendet, posteingang }: Ordner
): boolean {
  if (gesendet !== null && message.parentFolderId === gesendet) return true;
  const vomPostfach = von.adresse.toLowerCase() === address.toLowerCase();
  const anPostfach = (message.toRecipients ?? []).some(
    (empfaenger) => empfaenger.adresse.toLowerCase() === address.toLowerCase()
  );
  return (
    vomPostfach && !anPostfach && posteingang !== null && message.parentFolderId !== posteingang
  );
}
