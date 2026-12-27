import { getDb, toVersion } from './db';
import type { VerleihVorgang } from './verleih-model';

function groupByVerleih<T extends { verleih_id: number }>(rows: T[]): Map<number, T[]> {
  const grouped = new Map<number, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.verleih_id);
    if (group) group.push(row);
    else grouped.set(row.verleih_id, [row]);
  }
  return grouped;
}

export async function verleihExistiert(id: number): Promise<boolean> {
  const row = await getDb()
    .selectFrom('organisation.verleih')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst();
  return row !== undefined;
}

export async function getVerleih(): Promise<VerleihVorgang[]> {
  const db = getDb();
  const [vorgaenge, positionen, verlauf, mails] = await Promise.all([
    db.selectFrom('organisation.verleih').selectAll().orderBy('id', 'desc').execute(),
    db
      .selectFrom('organisation.verleih_position as p')
      .innerJoin('organisation.inventar_variante as i', 'i.id', 'p.variante_id')
      .select([
        'p.id',
        'p.verleih_id',
        'p.variante_id',
        'p.bezeichnung',
        'p.menge',
        'p.zurueck',
        'i.artikel_id',
      ])
      .execute(),
    db.selectFrom('organisation.verleih_verlauf').selectAll().orderBy('id').execute(),
    db
      .selectFrom('organisation.verleih_mail')
      .select(['verleih_id'])
      .where('gesendet', '=', false)
      .execute(),
  ]);
  const positionenByVerleih = groupByVerleih(positionen);
  const verlaufByVerleih = groupByVerleih(verlauf);
  const mailCounts = new Map<number, number>();
  for (const { verleih_id } of mails) {
    mailCounts.set(verleih_id, (mailCounts.get(verleih_id) ?? 0) + 1);
  }
  return vorgaenge.map((v) => ({
    id: v.id,
    etag: toVersion(v.version),
    status: v.status,
    eingetragenVon: v.antragsteller,
    entleiher: v.entleiher,
    kontakt: v.kontakt,
    verantwortlich: v.verantwortlich,
    von: v.von,
    bis: v.bis,
    notizen: v.notizen,
    positionen: (positionenByVerleih.get(v.id) ?? []).map((p) => ({
      id: p.id,
      varianteId: p.variante_id,
      artikelId: p.artikel_id,
      bezeichnung: p.bezeichnung,
      menge: p.menge,
      zurueck: p.zurueck,
    })),
    verlauf: (verlaufByVerleih.get(v.id) ?? []).map((e) => ({
      am: e.am.toISOString(),
      von: e.von,
      text: e.text,
    })),
    mailOffen: mailCounts.get(v.id) ?? 0,
  }));
}
