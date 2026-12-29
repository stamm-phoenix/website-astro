import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { getDb, toVersion } from './db';
import { ladeStaende } from './essen-stand';
import type { LiveQuelle } from './live-verteiler';
import { TEAM_NAMES_KEY } from './nikolaus-team-names';

/** What the live connections watch, each with the cheapest read that notices every change. */

/** A version that says nothing about what it was made from. */
function abdruck(...teile: (string | null)[]): string {
  return createHash('sha256').update(JSON.stringify(teile)).digest('hex').slice(0, 32);
}

/** A Planung by ID; the version is the `stand` of its view, so a page knows its own changes. */
export const PLANUNG_LIVE: LiveQuelle = {
  name: 'planung',
  intervalMs: 1500,
  lies: async (keys) => {
    const staende = await ladeStaende(keys.map(Number));
    return new Map([...staende].map(([id, stand]) => [String(id), stand]));
  },
};

/** Minutes by ID: their version and who writes where. Renewing the lock changes nothing. */
export const PROTOKOLL_LIVE: LiveQuelle = {
  name: 'protokoll',
  intervalMs: 2000,
  lies: async (keys) => {
    const now = Date.now();
    const rows = await getDb()
      .selectFrom('protokoll.protokoll as p')
      .leftJoin('protokoll.sperre as s', 's.protokoll_id', 'p.id')
      .select(['p.id', 'p.version', 's.login', 's.token', 's.until', 's.aktiver_punkt'])
      .where('p.id', 'in', keys.map(Number))
      .execute();
    return new Map(
      rows.map((row) => {
        const laeuft = row.until !== null && row.until.getTime() > now;
        return [
          String(row.id),
          abdruck(
            toVersion(row.version),
            row.login,
            row.token,
            row.aktiver_punkt,
            laeuft ? 'laeuft' : 'abgelaufen'
          ),
        ];
      })
    );
  },
};

/**
 * A day of the Nikolausdienst: its Dispo with the visits checked off, bookings, helpers, names of
 * the teams and settings. The database makes the hash, so no personal data is read for it.
 */
export const FAHRT_LIVE: LiveQuelle = {
  name: 'fahrt',
  intervalMs: 5000,
  lies: async (keys) => {
    const staende = await Promise.all(
      keys.map(async (date) => {
        const { rows } = await sql<{ stand: string }>`
          SELECT CONVERT(varchar(64), HASHBYTES('SHA2_256', CONCAT(
            CONVERT(nvarchar(max), N''),
            (SELECT * FROM nikolaus.dispo_visit WHERE date = ${date}
              ORDER BY booking_id FOR JSON PATH), N'|',
            (SELECT id, version FROM nikolaus.booking WHERE visit_date = ${date}
              ORDER BY id FOR JSON PATH), N'|',
            (SELECT a.helper_id, a.team, a.role, h.version
              FROM nikolaus.assignment AS a
              JOIN nikolaus.helper AS h ON h.id = a.helper_id
              WHERE a.date = ${date} ORDER BY a.helper_id FOR JSON PATH), N'|',
            (SELECT version FROM nikolaus.state WHERE state_key = ${TEAM_NAMES_KEY}
              FOR JSON PATH), N'|',
            (SELECT version FROM nikolaus.settings WHERE id = 1 FOR JSON PATH)
          )), 2) AS stand
        `.execute(getDb());
        return [date, rows[0].stand] as const;
      })
    );
    return new Map(staende);
  },
};
