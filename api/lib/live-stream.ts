import { beobachte, type LiveQuelle } from './live-verteiler';

/**
 * Server-Sent Events that only say that something changed. They carry a version, never content: the
 * page then loads the data from the usual endpoint, which checks the access as always.
 *
 * Events: `stand` with the version as JSON (at once and after every change) and `ende` before a
 * planned end, after which the page connects again. Any other end is a failure.
 */

/** Kept in one place so the tests can shorten them. */
export const LIVE_ZEITEN = {
  /** Below the 240 seconds after which Azure Container Apps ends every request. */
  dauerMs: 200_000,
  /** Spread over this time, so pages opened together do not all come back together. */
  streuungMs: 20_000,
  /** Keeps proxies from ending a quiet connection; the access is checked again each time. */
  pulsMs: 25_000,
};

/** Above these, a page gets a 503 and asks regularly as before. */
export const LIVE_GRENZEN = { proReplika: 200, proEintrag: 40 };

/** Chunks a connection may leave unread before it counts as gone. */
const MAX_RUECKSTAU = 32;

interface Verbindung {
  eintrag: string;
  /** Tells the page to connect again and ends the connection. */
  verabschiede(): void;
}

const offen = new Set<Verbindung>();

export interface LiveAnfrage {
  quelle: LiveQuelle;
  key: string;
  /** Whether the person may see the entry; asked before every event, also the first, and pulse. */
  darf(): Promise<boolean>;
}

/** Without the types of Azure Functions, because the demo API of the website uses this as well. */
export interface LiveAntwort {
  status: number;
  headers: Record<string, string>;
  body?: ReadableStream<Uint8Array>;
  jsonBody?: unknown;
}

const VOLL: LiveAntwort = {
  status: 503,
  headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
  jsonBody: {
    error: 'LIVE_VOLL',
    code: 'LIVE_VOLL',
    message: 'Gerade sind zu viele Live-Verbindungen offen.',
  },
};

const KEIN_ZUGANG: LiveAntwort = {
  status: 404,
  headers: { 'Cache-Control': 'no-store' },
  jsonBody: {
    error: 'NOT_FOUND',
    code: 'NOT_FOUND',
    message: 'Der Eintrag wurde nicht gefunden.',
  },
};

/** The open connections of this replica, for the tests and measurements. */
export function offeneLiveStreams(): number {
  return offen.size;
}

/** Before the server stops: every page connects again, then to another replica. */
export function beendeLiveStreams(): void {
  for (const verbindung of [...offen]) verbindung.verabschiede();
}

/** The stream of an entry, or a refusal; an error of `darf` is the caller's to answer. */
export async function liveAntwort({ quelle, key, darf }: LiveAnfrage): Promise<LiveAntwort> {
  const stand = (await quelle.lies([key])).get(key);
  // After the read, not before: a version of a time without access must not become the first signal
  if (!(await darf())) return KEIN_ZUGANG;
  const eintrag = `${quelle.name}:${key}`;
  const gleiche = [...offen].filter((verbindung) => verbindung.eintrag === eintrag).length;
  if (offen.size >= LIVE_GRENZEN.proReplika || gleiche >= LIVE_GRENZEN.proEintrag) return VOLL;
  return {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
    body: oeffne({ quelle, key, darf }, eintrag, stand),
  };
}

function oeffne(
  { quelle, key, darf }: LiveAnfrage,
  eintrag: string,
  stand: string | undefined
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let schliesse = (): void => undefined;

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        let zu = false;
        const sende = (text: string): void => {
          if (zu) return;
          controller.enqueue(encoder.encode(text));
          if ((controller.desiredSize ?? 0) < -MAX_RUECKSTAU) beende();
        };
        const melde = (version: string | undefined): void =>
          sende(`event: stand\ndata: ${JSON.stringify(version ?? null)}\n\n`);
        /** Sends only while the person may see the entry; otherwise the connection ends. */
        const geprueft = async (senden: () => void): Promise<void> => {
          const erlaubt = await darf().catch(() => false);
          if (erlaubt) senden();
          else beende();
        };
        const verbindung: Verbindung = {
          eintrag,
          verabschiede: () => {
            sende('event: ende\ndata: null\n\n');
            beende();
          },
        };
        const stoppe = beobachte(quelle, {
          key,
          stand,
          geaendert: (version) => void geprueft(() => melde(version)),
          gestoert: () => beende(),
        });
        const puls = setInterval(
          () => void geprueft(() => sende(': puls\n\n')),
          LIVE_ZEITEN.pulsMs
        );
        const frist = setTimeout(
          () => verbindung.verabschiede(),
          LIVE_ZEITEN.dauerMs + Math.random() * LIVE_ZEITEN.streuungMs
        );
        puls.unref();
        frist.unref();
        schliesse = () => {
          zu = true;
          clearInterval(puls);
          clearTimeout(frist);
          stoppe();
          offen.delete(verbindung);
        };
        function beende(): void {
          if (zu) return;
          schliesse();
          controller.close();
        }
        offen.add(verbindung);
        melde(stand);
      },
      // The page went away
      cancel: () => schliesse(),
    },
    { highWaterMark: 1 }
  );
}
