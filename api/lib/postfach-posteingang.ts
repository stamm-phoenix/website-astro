import type { z } from 'zod';
import {
  collectionSchema,
  guarded,
  IMMUTABLE,
  leseZusammen,
  mailboxPath,
  readCollection,
  type GraphAnfrage,
} from './postfach-graph-basis';
import type { InboxNachricht } from './postfach-model';
import {
  bekannteOrdnerId,
  istGesendet,
  KOPF_SELECT,
  listMessageSchema,
  merkeOrdnerId,
  ordnerAnfrage,
  ordnerAusAntwort,
  ordnerVon,
  toInbox,
  type Ordner,
} from './postfach-nachricht';

/**
 * What the list and the start page read of a shared mailbox. Everything comes with one request to
 * Graph (`leseZusammen`), because nothing in it needs another answer first; only an inbox with
 * more messages than are read takes a second one.
 */

/** Messages of the inbox and of the archive the list reads; older ones are left to Outlook. */
const INBOX_LIMIT = 100;
/** Newest messages of all folders read for the person of the listed conversations. */
const WEITERE_LIMIT = 200;
/** Conversations asked for in one filter; Graph limits the length of a filter. */
const KONVERSATIONEN_JE_ABFRAGE = 10;

/**
 * What the list of a mailbox reads: the newest messages of the inbox and of the archive, and the
 * received messages of the inbox's conversations in other folders. `begrenzt`: the inbox or the
 * archive holds more than were read.
 */
export interface Posteingang {
  nachrichten: InboxNachricht[];
  begrenzt: boolean;
}

type Nachricht = z.output<typeof listMessageSchema>;

function neuesteAnfrage(pfad: string, anzahl: number): GraphAnfrage {
  return {
    path: pfad,
    query: { $top: String(anzahl), $select: KOPF_SELECT, $orderby: 'receivedDateTime desc' },
    prefer: [IMMUTABLE],
  };
}

/** The messages of an answer; a failed one throws its error. */
function nachrichtenAus(ergebnis: PromiseSettledResult<unknown>): Nachricht[] {
  if (ergebnis.status === 'rejected') throw ergebnis.reason;
  return readCollection(listMessageSchema, ergebnis.value).filter((message) => !message.isDraft);
}

function istBegrenzt(ergebnis: PromiseSettledResult<unknown>): boolean {
  if (ergebnis.status === 'rejected') return false;
  const { data } = collectionSchema.safeParse(ergebnis.value);
  return !!data && (data.value.length >= INBOX_LIMIT || data['@odata.nextLink'] !== undefined);
}

/** Like `nachrichtenAus` for what the list can do without: a failure is logged and leaves it out. */
function falls(ergebnis: PromiseSettledResult<unknown>, was: string): Nachricht[] {
  try {
    return nachrichtenAus(ergebnis);
  } catch (error: unknown) {
    console.error(`[postfach] ${was} nicht lesbar`, error);
    return [];
  }
}

/** The ID of the folder all these messages lie in, kept for the other reads. */
function ordnerAus(
  address: string,
  ordner: 'inbox' | 'archive',
  messages: readonly Nachricht[]
): string | null {
  const id = messages.find((message) => message.parentFolderId)?.parentFolderId;
  if (!id) return bekannteOrdnerId(address, ordner);
  merkeOrdnerId(address, ordner, id);
  return id;
}

export async function readInbox(address: string): Promise<Posteingang> {
  return guarded(address, async () => {
    const mailbox = mailboxPath(address);
    const gesendetBekannt = bekannteOrdnerId(address, 'sentitems');
    const [inbox, archiv, alle, gesendet] = await leseZusammen([
      neuesteAnfrage(`${mailbox}/mailFolders/inbox/messages`, INBOX_LIMIT),
      neuesteAnfrage(`${mailbox}/mailFolders/archive/messages`, INBOX_LIMIT),
      neuesteAnfrage(`${mailbox}/messages`, WEITERE_LIMIT),
      ...(gesendetBekannt ? [] : [ordnerAnfrage(address, 'sentitems')]),
    ]);
    const imPosteingang = nachrichtenAus(inbox);
    // A mailbox without an archive has nothing done there; the inbox still shows
    const archiviert = falls(archiv, `Archiv von ${address}`);
    const ordnerIds: Ordner = {
      gesendet:
        gesendetBekannt ??
        (gesendet?.status === 'fulfilled'
          ? ordnerAusAntwort(address, 'sentitems', gesendet.value)
          : null),
      posteingang: ordnerAus(address, 'inbox', imPosteingang),
      archiv: ordnerAus(address, 'archive', archiviert),
    };
    // With an empty inbox its ID may be unknown, but these lie in the archive, not there
    const imArchiv: Ordner = { ...ordnerIds, posteingang: ordnerIds.posteingang ?? '' };
    const offen = imPosteingang.map((message) => toInbox(message, 'posteingang'));
    const erledigt = archiviert
      .map((message) => ({ message, base: toInbox(message, 'archiv') }))
      .filter(({ message, base }) => !istGesendet(message, base.von, address, imArchiv))
      .map(({ base }) => base);
    // With more in the inbox than was read, an archived conversation may still have an older
    // message there: then it is open, not done
    const inboxBegrenzt = istBegrenzt(inbox);
    const aelterOffen = inboxBegrenzt ? await readImPosteingang(address, offen, erledigt) : [];
    return {
      nachrichten: [
        ...offen,
        ...aelterOffen,
        ...erledigt,
        ...weitere(address, offen, falls(alle, `Weitere Ordner von ${address}`), ordnerIds),
      ],
      begrenzt: inboxBegrenzt || istBegrenzt(archiv),
    };
  });
}

/**
 * The messages still in the inbox of the archived conversations that are not among the inbox
 * messages read. Failing, these conversations show as done until the inbox is smaller; the
 * reading view and every change read the whole conversation anyway.
 */
async function readImPosteingang(
  address: string,
  offen: readonly InboxNachricht[],
  erledigt: readonly InboxNachricht[]
): Promise<InboxNachricht[]> {
  const gelesen = new Set(offen.map((nachricht) => nachricht.konversation));
  const gesucht = [...new Set(erledigt.map((nachricht) => nachricht.konversation))].filter(
    (konversation) => !gelesen.has(konversation)
  );
  if (!gesucht.length) return [];
  const anfragen: GraphAnfrage[] = [];
  for (let start = 0; start < gesucht.length; start += KONVERSATIONEN_JE_ABFRAGE)
    anfragen.push({
      path: `${mailboxPath(address)}/mailFolders/inbox/messages`,
      query: {
        $filter: gesucht
          .slice(start, start + KONVERSATIONEN_JE_ABFRAGE)
          .map((konversation) => `conversationId eq '${konversation.replaceAll("'", "''")}'`)
          .join(' or '),
        $select: KOPF_SELECT,
        $top: String(INBOX_LIMIT),
      },
      prefer: [IMMUTABLE],
    });
  try {
    return (await leseZusammen(anfragen))
      .flatMap(nachrichtenAus)
      .filter((message) => gesucht.includes(message.conversationId))
      .map((message) => toInbox(message, 'posteingang'));
  } catch (error: unknown) {
    console.error(
      `[postfach] Ältere Nachrichten im Posteingang von ${address} nicht lesbar`,
      error
    );
    return [];
  }
}

/**
 * The received messages of the conversations in the inbox outside it, since the oldest one
 * listed: an earlier message may name the responsible person, as in the reading view. Without
 * them the list still shows; the reading view and every change read the whole conversation anyway.
 */
function weitere(
  address: string,
  inbox: readonly InboxNachricht[],
  alle: readonly Nachricht[],
  ordnerIds: Ordner
): InboxNachricht[] {
  if (!inbox.length) return [];
  const imPosteingang = new Set(inbox.map((nachricht) => nachricht.id));
  const konversationen = new Set(inbox.map((nachricht) => nachricht.konversation));
  const aelteste = inbox.reduce((a, b) => (b.am < a ? b.am : a), inbox[0].am);
  return alle
    .filter(
      (message) => !imPosteingang.has(message.id) && konversationen.has(message.conversationId)
    )
    .map((message) => ({ message, base: toInbox(message, ordnerVon(message, ordnerIds)) }))
    .filter(
      ({ message, base }) =>
        base.am >= aelteste && !istGesendet(message, base.von, address, ordnerIds)
    )
    .map(({ base }) => base);
}
