import { getDb, toVersion } from './db';
import { geteilt } from './live-geteilt';
import {
  SPERRE_COLUMNS,
  joinedSperre,
  ladeEditorZeile,
  toEditorDetail,
  type EditorZeile,
  type JoinedSperre,
} from './protokoll-editor';
import type { ProtokollEditorDetail, ProtokollLiveResponse } from './protokoll-editor-model';

type Gesehen = JoinedSperre & { version: Buffer };

/** The version with the lock as stored, the same for every reader. */
function standVon(row: Gesehen): string {
  return JSON.stringify([
    toVersion(row.version),
    row.sperre_token,
    row.sperre_until,
    row.sperre_aktiver_punkt,
  ]);
}

interface Geladen {
  zeile: EditorZeile;
  /** The lock is left out of the type: whose it is depends on the tab that asks. */
  protokoll: Omit<ProtokollEditorDetail, 'sperre'>;
}

/** Reads and checks the stored content, which takes far longer than answering with it. */
async function lade(id: number): Promise<Geladen | undefined> {
  const zeile = await ladeEditorZeile(id);
  if (!zeile) return undefined;
  return { zeile, protokoll: toEditorDetail(zeile, null, new Date()) };
}

/**
 * The minutes with their lock from one statement, so the text and the item being written belong
 * together, and never older than what this reader saw before. Everyone who saw the same shares one
 * read. The version only grows, but a lock comes and goes: when the shared read has the same
 * version with another lock, it may be the older one, and this reader reads once on its own.
 */
async function ladeAbStand(id: number, gesehen: Gesehen): Promise<Geladen | undefined> {
  const stand = standVon(gesehen);
  const geladen = await geteilt(`protokoll:${id}:${stand}`, () => lade(id));
  if (!geladen) return undefined;
  const { zeile } = geladen;
  const passt = Buffer.compare(zeile.version, gesehen.version) > 0 || standVon(zeile) === stand;
  return passt ? geladen : lade(id);
}

/**
 * The live check of the readers: who writes, and the full minutes only if their version is no
 * longer `etag`, so an unchanged check stays one small statement.
 */
export async function getEditorLive(
  id: number,
  etag: string,
  token: string | null,
  now: Date = new Date()
): Promise<ProtokollLiveResponse | undefined> {
  const row = await getDb()
    .selectFrom('protokoll.protokoll as p')
    .leftJoin('protokoll.sperre as s', 's.protokoll_id', 'p.id')
    .select('p.version')
    .select(SPERRE_COLUMNS)
    .where('p.id', '=', id)
    .executeTakeFirst();
  if (!row) return undefined;
  const current = toVersion(row.version);
  if (current === etag)
    return { etag: current, sperre: joinedSperre(row, id, token, now), protokoll: null };
  const geladen = await ladeAbStand(id, row);
  if (!geladen) return undefined;
  const { zeile, protokoll } = geladen;
  const sperre = joinedSperre(zeile, id, token, now);
  return { etag: protokoll.etag, sperre, protokoll: { ...protokoll, sperre } };
}
