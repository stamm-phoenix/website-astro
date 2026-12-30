import { gruppiereNachTag, tagText, zeitraumText } from './reisetagebuch';
import type { ReiseBeitrag, ReiseFoto, ReiseTagebuch } from '../../../api/lib/reisetagebuch-model';

/** The slides of the presentation of a diary, tested in `test/reise-praesentation.test.ts`. */
export type Folie =
  | { art: 'titel'; titel: string; zeitraum: string; beschreibung: string }
  | { art: 'tag'; nummer: number; datum: string; text: string }
  | { art: 'beitrag'; beitrag: ReiseBeitrag }
  | { art: 'foto'; beitrag: ReiseBeitrag; foto: ReiseFoto; nummer: number; anzahl: number }
  | { art: 'ende'; titel: string };

/**
 * Title, then per day a day slide, per post a text slide (if it has a title or text, and always
 * for a post „Unterwegs“) and one slide per photo, and an end slide.
 */
export function praesentationsFolien(tagebuch: ReiseTagebuch): Folie[] {
  const beitraege = tagebuch.beitraege;
  const folien: Folie[] = [
    {
      art: 'titel',
      titel: tagebuch.titel,
      zeitraum: zeitraumText(beitraege[0]?.datum ?? null, beitraege.at(-1)?.datum ?? null),
      beschreibung: tagebuch.beschreibung,
    },
  ];
  for (const tag of gruppiereNachTag(beitraege)) {
    folien.push({ art: 'tag', nummer: tag.nummer, datum: tag.datum, text: tagText(tag.datum) });
    for (const beitrag of tag.beitraege) {
      if (beitrag.titel || beitrag.text || beitrag.art === 'unterwegs') {
        folien.push({ art: 'beitrag', beitrag });
      }
      beitrag.fotos.forEach((foto, index) =>
        folien.push({ art: 'foto', beitrag, foto, nummer: index + 1, anzahl: beitrag.fotos.length })
      );
    }
  }
  folien.push({ art: 'ende', titel: tagebuch.titel });
  return folien;
}

/** Seconds a slide stays with „Automatisch weiter“; photos shorter than text. */
export function folienDauer(folie: Folie): number {
  if (folie.art === 'beitrag') {
    const woerter = `${folie.beitrag.titel} ${folie.beitrag.text}`.trim().split(/\s+/).length;
    return Math.min(20, Math.max(6, Math.round(woerter / 3)));
  }
  // A video plays to its end (at most two minutes) before the next slide
  if (folie.art === 'foto' && folie.foto.video) {
    const sekunden = Math.ceil((folie.foto.video.dauerMs ?? 30_000) / 1000);
    return Math.min(120, Math.max(5, sekunden + 1));
  }
  return folie.art === 'foto' ? 5 : 4;
}

/** The slide `nummer` within the ones there are; the first one while the diary is loading. */
export function folienPlatz(nummer: number, anzahl: number): number {
  return Math.max(0, Math.min(anzahl - 1, nummer));
}

/** The slide a key leads to; `null` for a key that means nothing here. */
export function folieNachTaste(taste: string, nummer: number, anzahl: number): number | null {
  if (['ArrowRight', 'PageDown', ' '].includes(taste)) return folienPlatz(nummer + 1, anzahl);
  if (['ArrowLeft', 'PageUp'].includes(taste)) return folienPlatz(nummer - 1, anzahl);
  if (taste === 'Home') return 0;
  if (taste === 'End') return folienPlatz(anzahl - 1, anzahl);
  return null;
}
