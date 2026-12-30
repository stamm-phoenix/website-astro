import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Finds out for all live connections of this replica whether something changed: one small read per
 * source and interval, however many people watch. Every replica reads the database itself, so a
 * change saved on another one is noticed too, without messages between them.
 */

/** Something that can be watched; `key` names one entry of it, e.g. the ID of the minutes. */
export interface LiveQuelle {
  name: string;
  intervalMs: number;
  /** The versions of the entries; one that no longer exists is missing. */
  lies(keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export interface LiveAbo {
  key: string;
  /** The version the subscriber knows; `undefined` for an entry that does not exist. */
  stand: string | undefined;
  geaendert(stand: string | undefined): void;
  /** The database did not answer several times: the subscriber must look for itself. */
  gestoert(): void;
}

/** Failed reads in a row after which the connections end and the pages ask on their own again. */
const MAX_FEHLER = 3;

/**
 * Outside any request: the reads belong to no page, so they must not count towards the timings and
 * the monitoring of the request that happened to start them.
 */
const ohneAnfrage = AsyncLocalStorage.snapshot();

class Beobachter {
  private readonly abos = new Set<LiveAbo>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private liest = false;
  private fehler = 0;

  constructor(private readonly quelle: LiveQuelle) {}

  abonniere(abo: LiveAbo): () => void {
    this.abos.add(abo);
    this.plane();
    return () => {
      this.abos.delete(abo);
      if (this.abos.size > 0) return;
      clearTimeout(this.timer);
      this.timer = undefined;
      this.fehler = 0;
    };
  }

  private plane(): void {
    if (this.timer || this.liest || this.abos.size === 0) return;
    this.timer = ohneAnfrage(() => setTimeout(() => void this.pruefe(), this.quelle.intervalMs));
    this.timer.unref();
  }

  private async pruefe(): Promise<void> {
    this.timer = undefined;
    this.liest = true;
    // Someone who joins during the read may know a newer version than it returns
    const abos = [...this.abos];
    try {
      const staende = await this.quelle.lies([...new Set(abos.map((abo) => abo.key))]);
      this.fehler = 0;
      for (const abo of abos) {
        const stand = staende.get(abo.key);
        if (!this.abos.has(abo) || stand === abo.stand) continue;
        abo.stand = stand;
        abo.geaendert(stand);
      }
    } catch {
      this.fehler += 1;
      if (this.fehler >= MAX_FEHLER) for (const abo of [...this.abos]) abo.gestoert();
    } finally {
      this.liest = false;
      this.plane();
    }
  }
}

const beobachter = new Map<LiveQuelle, Beobachter>();

/** Reports every change of the entry until the returned function is called. */
export function beobachte(quelle: LiveQuelle, abo: LiveAbo): () => void {
  let eintrag = beobachter.get(quelle);
  if (!eintrag) beobachter.set(quelle, (eintrag = new Beobachter(quelle)));
  return eintrag.abonniere(abo);
}
