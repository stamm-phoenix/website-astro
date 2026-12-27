import type { Db } from './db';
import type { VerleihInput, VerleihPositionInput } from './verleih-model';
import { ValidationError } from './validation/errors';
import { pruefeVerleihBestand } from './verleih-bestand';

/** The caller holds the inventory lock. Returned quantities and position IDs survive edits. */
export async function speichereVerleihPositionen(
  db: Db,
  id: number,
  input: VerleihInput,
  zeitraumGeaendert: boolean
): Promise<boolean> {
  const existing = await db
    .selectFrom('organisation.verleih_position')
    .selectAll()
    .where('verleih_id', '=', id)
    .execute();
  const existingByVariant = new Map(existing.map((p) => [p.variante_id, p]));
  const kept = new Set(input.positionen.map((p) => p.varianteId));
  if (existing.some((p) => !kept.has(p.variante_id) && p.zurueck > 0))
    throw new ValidationError({
      positionen: 'Material mit einer Rückgabe kann nicht entfernt werden.',
    });
  const pruefen: VerleihPositionInput[] = [];
  const neueVarianten: number[] = [];
  for (const p of input.positionen) {
    const old = existingByVariant.get(p.varianteId);
    if (!old) neueVarianten.push(p.varianteId);
    if (p.menge < (old?.zurueck ?? 0))
      throw new ValidationError({
        positionen: 'Die Menge darf nicht kleiner sein als die bereits zurückgegebene Menge.',
      });
    const offen = p.menge - (old?.zurueck ?? 0);
    if (offen > 0 && (zeitraumGeaendert || !old || p.menge > old.menge))
      pruefen.push({ varianteId: p.varianteId, menge: offen });
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const bezeichnungen = await pruefeVerleihBestand(
    db,
    pruefen,
    input.von,
    input.bis < today ? '9999-12-31' : input.bis,
    id,
    neueVarianten
  );
  for (const p of existing) {
    if (!kept.has(p.variante_id))
      await db.deleteFrom('organisation.verleih_position').where('id', '=', p.id).execute();
  }
  const neuePositionen = [];
  for (const p of input.positionen) {
    const old = existingByVariant.get(p.varianteId);
    if (old) {
      await db
        .updateTable('organisation.verleih_position')
        .set({ menge: p.menge })
        .where('id', '=', old.id)
        .execute();
    } else {
      const bezeichnung = bezeichnungen.get(p.varianteId);
      if (bezeichnung === undefined)
        throw new ValidationError({ positionen: 'Ein Material wurde entfernt. Bitte neu laden.' });
      neuePositionen.push({
        verleih_id: id,
        variante_id: p.varianteId,
        bezeichnung,
        menge: p.menge,
      });
    }
  }
  if (neuePositionen.length)
    await db.insertInto('organisation.verleih_position').values(neuePositionen).execute();
  return input.positionen.every(
    (p) => p.menge === (existingByVariant.get(p.varianteId)?.zurueck ?? 0)
  );
}
