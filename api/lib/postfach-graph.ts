import { z } from 'zod';
import {
  guarded,
  IMMUTABLE,
  mailboxPath,
  nextLinkOf,
  postfachGraph,
  readCollection,
} from './postfach-graph-basis';
import {
  alsAnhang,
  embedInlineImages,
  isFileAttachment,
  readAttachments,
} from './postfach-anhaenge';
import { KONVERSATION_MAX } from './postfach-model';
import type { InboxNachricht, MailNachricht } from './postfach-model';
import {
  fullMessageSchema,
  istGesendet,
  KOPF_SELECT,
  listMessageSchema,
  ordner,
  ordnerVon,
  toInbox,
} from './postfach-nachricht';

export {
  AnhangNichtLadbarError,
  PostfachZugriffError,
  postfachGraph,
} from './postfach-graph-basis';
export { ANHANG_MAX, readAnhang } from './postfach-anhaenge';

/**
 * Reading the conversations of the shared mailboxes (the list: `postfach-posteingang.ts`) through Microsoft Graph with the API's app registration
 * (`Mail.ReadWrite`, scoped to the mailboxes with RBAC for Applications, see
 * `docs/postfaecher.md`). Reading leaves `isRead` of Outlook alone; the status and the
 * responsible person are the flags and categories of the messages (`postfach-schreiben.ts`).
 *
 * All IDs are immutable IDs (`Prefer: IdType="ImmutableId"`), so a message keeps its ID when
 * someone moves it in Outlook.
 */

/** Messages of a conversation read per request, and the pages read at most. */
const KONVERSATION_SEITE = 50;
const KONVERSATION_SEITEN = KONVERSATION_MAX / KONVERSATION_SEITE;

/** The messages of a conversation in every folder, oldest first, with up to 200 read. */
async function readKonversationsNachrichten<S extends typeof listMessageSchema>(
  address: string,
  konversationId: string,
  schema: S,
  select: string,
  prefer: string[]
): Promise<{ messages: z.output<S>[]; vollstaendig: boolean }> {
  const path = `${mailboxPath(address)}/messages`;
  // Sorting together with this filter is refused by Exchange; the list is sorted here
  let response = await postfachGraph.get(
    path,
    {
      $filter: `conversationId eq '${konversationId.replaceAll("'", "''")}'`,
      $select: select,
      $top: String(KONVERSATION_SEITE),
    },
    prefer
  );
  const gelesen = readCollection(schema, response);
  let next = nextLinkOf(response, path);
  for (let seite = 1; next && seite < KONVERSATION_SEITEN; seite++) {
    response = await postfachGraph.next(next, prefer);
    gelesen.push(...readCollection(schema, response));
    next = nextLinkOf(response, path);
  }
  const messages = gelesen
    .filter((message) => !message.isDraft && message.conversationId === konversationId)
    .sort((a, b) => a.receivedDateTime.localeCompare(b.receivedDateTime));
  return { messages, vollstaendig: next === null };
}

/**
 * The received messages of a conversation in every folder, without bodies, with their flags and
 * categories: what a change of the status or the responsible person works on.
 */
export async function readKonversationStand(
  address: string,
  konversationId: string
): Promise<{ nachrichten: InboxNachricht[]; vollstaendig: boolean }> {
  return guarded(address, async () => {
    const [{ messages, vollstaendig }, ordnerIds] = await Promise.all([
      readKonversationsNachrichten(address, konversationId, listMessageSchema, KOPF_SELECT, [
        IMMUTABLE,
      ]),
      ordner(address),
    ]);
    const nachrichten = messages
      .map((message) => ({ message, base: toInbox(message, ordnerVon(message, ordnerIds)) }))
      .filter(({ message, base }) => !istGesendet(message, base.von, address, ordnerIds))
      .map(({ base }) => base);
    return { nachrichten, vollstaendig };
  });
}

export interface Konversation {
  nachrichten: MailNachricht[];
  /** The received ones with their flags and categories. */
  eingegangen: InboxNachricht[];
  vollstaendig: boolean;
  /** What Outlook on the web needs to open the newest received message; null if unknown. */
  restId: string | null;
}

/**
 * All messages of a conversation in the mailbox, in every folder (so answers from Sent Items
 * show), oldest first.
 */
export async function readKonversation(
  address: string,
  konversationId: string
): Promise<Konversation> {
  return guarded(address, async () => {
    const [{ messages, vollstaendig }, ordnerIds] = await Promise.all([
      readKonversationsNachrichten(
        address,
        konversationId,
        fullMessageSchema,
        `${KOPF_SELECT},ccRecipients,body`,
        [IMMUTABLE, 'outlook.body-content-type="html"']
      ),
      ordner(address),
    ]);
    const eingegangen: InboxNachricht[] = [];
    const inhalte = Promise.all(
      messages.map(async (message): Promise<MailNachricht> => {
        const base = toInbox(message, ordnerVon(message, ordnerIds));
        const gesendet = istGesendet(message, base.von, address, ordnerIds);
        if (!gesendet) eingegangen.push(base);
        const isHtml = message.body?.contentType.toLowerCase() === 'html';
        let html = isHtml ? (message.body?.content ?? '') : null;
        const mitCid = html !== null && /cid:/i.test(html);
        const needsAttachments = message.hasAttachments || mitCid;
        const attachments = needsAttachments ? await readAttachments(address, message.id) : [];
        let eingebettet = new Set<string>();
        if (html !== null && mitCid) {
          ({ html, eingebettet } = await embedInlineImages(
            address,
            message.id,
            html,
            attachments.filter((entry) => entry.isInline && isFileAttachment(entry))
          ));
        }
        return {
          id: base.id,
          von: base.von,
          an: message.toRecipients ?? [],
          cc: message.ccRecipients ?? [],
          am: base.am,
          betreff: base.betreff,
          vorschau: base.vorschau,
          html,
          text: isHtml ? null : (message.body?.content ?? base.vorschau),
          // Inline images too large to embed stay reachable as attachments
          anhaenge: attachments.filter((entry) => !eingebettet.has(entry.id)).map(alsAnhang),
          gesendet,
          imPosteingang: base.ordner === 'posteingang',
        };
      })
    );
    // The received ones are sorted out by now; only their attachments are still on the way
    const neueste = (eingegangen.length ? eingegangen : messages).at(-1);
    const [nachrichten, restId] = await Promise.all([
      inhalte,
      neueste ? readRestId(address, neueste.id) : null,
    ]);
    return { nachrichten, eingegangen, vollstaendig, restId };
  });
}

const translateSchema = z.object({
  value: z.array(z.object({ targetId: z.string().min(1) })).min(1),
});

/** The REST ID Outlook on the web needs for a message, or null if Graph cannot tell. */
async function readRestId(address: string, immutableId: string): Promise<string | null> {
  try {
    const response = await postfachGraph.post(`${mailboxPath(address)}/translateExchangeIds`, {
      inputIds: [immutableId],
      sourceIdType: 'restImmutableEntryId',
      targetIdType: 'restId',
    });
    const parsed = translateSchema.safeParse(response);
    return parsed.success ? parsed.data.value[0].targetId : null;
  } catch {
    // Without the link the reading view still works; the mailbox link remains
    return null;
  }
}
