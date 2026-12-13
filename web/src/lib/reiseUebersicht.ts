import { zeitraumText } from './reisetagebuch';
import {
  darfSchreiben,
  type ReiseBeitrag,
  type ReiseTagebuch,
} from '../../../api/lib/reisetagebuch-model';

/** The overview at the top of a diary, tested in `test/reise-uebersicht.test.ts`. */

const TAG_MS = 24 * 60 * 60 * 1000;

/** „20 Tage · 11.–30. November 2026“; empty without posts. */
export function dauerText(von: string | null, bis: string | null): string {
  if (!von || !bis) return '';
  const tage =
    Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / TAG_MS) + 1;
  return `${tage} ${tage === 1 ? 'Tag' : 'Tage'} · ${zeitraumText(von, bis)}`;
}

let regionen: Intl.DisplayNames | null | undefined;

/** German name of a country by its ISO code, e.g. „Sri Lanka“; the code if unknown. */
export function landName(code: string): string {
  if (regionen === undefined) {
    try {
      regionen = new Intl.DisplayNames(['de'], { type: 'region' });
    } catch {
      regionen = null;
    }
  }
  try {
    return regionen?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The countries of the posts, in the order they were first visited. */
export function laender(tagebuch: Pick<ReiseTagebuch, 'beitraege'>): string[] {
  const codes = [
    ...new Set(tagebuch.beitraege.flatMap((b) => (b.land ? [b.land.toUpperCase()] : []))),
  ];
  return codes.map(landName);
}

/** „Anna, Ben und 3 weiteren“ */
export function namenText(namen: string[], zeigen = 2): string {
  if (namen.length <= zeigen + 1) {
    return namen.length <= 1
      ? (namen[0] ?? '')
      : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`;
  }
  return `${namen.slice(0, zeigen).join(', ')} und ${namen.length - zeigen} weiteren`;
}

/** „Von dir, Anna und 2 weiteren“: the people who may write, the person asking first. */
export function autorenText(tagebuch: Pick<ReiseTagebuch, 'personen' | 'login'>): string {
  const schreibende = tagebuch.personen.filter((p) => darfSchreiben(p.rolle));
  const ich = schreibende.some((p) => p.login && p.login === tagebuch.login);
  const andere = schreibende
    .filter((p) => !(p.login && p.login === tagebuch.login))
    .map((p) => p.name);
  const namen = ich ? ['dir', ...andere] : andere;
  return namen.length > 0 ? `Von ${namenText(namen)}` : '';
}

/** „Geteilt mit Tamara, Christian und 12 weiteren“: readers and guests with access. */
export function geteiltText(
  tagebuch: Pick<ReiseTagebuch, 'personen' | 'gaeste' | 'login'>
): string {
  const namen = [
    ...tagebuch.personen
      .filter((p) => !darfSchreiben(p.rolle))
      .map((p) => (p.login && p.login === tagebuch.login ? 'dir' : p.name)),
    ...tagebuch.gaeste.filter((g) => g.status === 'freigegeben').map((g) => g.name),
  ];
  return namen.length > 0 ? `Geteilt mit ${namenText(namen)}` : 'Mit niemandem geteilt';
}

/** „Von dir und Anna“: everyone who wrote or changed a post, the person asking as „dir“. */
export function beitragAutorenText(
  beitrag: Pick<ReiseBeitrag, 'autoren' | 'autorName'>,
  login: string
): string {
  const autoren =
    beitrag.autoren.length > 0 ? beitrag.autoren : [{ login: '', name: beitrag.autorName }];
  const ich = autoren.some((a) => a.login && a.login === login);
  const andere = autoren.filter((a) => !(a.login && a.login === login)).map((a) => a.name);
  return `Von ${namenText(ich ? ['dir', ...andere] : andere, 3)}`;
}

/** „Anna und Ben“ for the export and the presentation. */
export function autorenNamen(beitrag: Pick<ReiseBeitrag, 'autoren' | 'autorName'>): string {
  return beitrag.autoren.length > 0
    ? beitrag.autoren.map((a) => a.name).join(', ')
    : beitrag.autorName;
}
