/** Export of the Einteilung as shown: a compact PNG, e.g. for a messenger group, or a PDF. */
import { saveFile } from './api';
import { formatShortDate } from './nikolausAdmin';
import { formatDay } from './format';
import type { EinteilungAssignment, EinteilungDay } from './nikolausEinteilung';
import {
  buildEinteilungBild,
  renderEinteilungBild,
  shareOrSaveImage,
} from './nikolausEinteilungBild';

export type EinteilungExportKind = 'bild' | 'pdf';

export interface EinteilungExport {
  days: EinteilungDay[];
  assignments: EinteilungAssignment[];
  name: (personId: string) => string;
  teamColor: (team: string) => string;
  /** The name a team got for the day, if any. */
  teamLabel?: (date: string, team: string) => string | undefined;
  /** Whether the draft is not saved yet; the subtitle says so. */
  draft: boolean;
}

/**
 * Builds the file and downloads or shares it. Returns `false` when the person cancelled the
 * sharing dialog.
 */
export async function exportEinteilungFile(
  kind: EinteilungExportKind,
  shown: EinteilungExport
): Promise<boolean> {
  const now = new Date();
  const stand = formatDay(now, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const bild = {
    title: 'Nikolaus-Einteilung',
    subtitle: `Stand ${stand} Uhr${shown.draft ? ' · Entwurf, nicht gespeichert' : ''}`,
    days: buildEinteilungBild(
      shown.days,
      shown.assignments,
      shown.name,
      shown.teamColor,
      formatShortDate,
      shown.teamLabel
    ),
  };
  const fileName = `nikolaus-einteilung-${now.toLocaleDateString('sv-SE')}`;
  if (kind === 'pdf') {
    const { downloadEinteilungPdf } = await import('./nikolausEinteilungPdf');
    await downloadEinteilungPdf(bild, `${fileName}.pdf`);
    return true;
  }
  const blob = await renderEinteilungBild(bild);
  return shareOrSaveImage(blob, `${fileName}.png`, saveFile);
}

/**
 * The question before an export that may mislead: an unsaved draft, or persons on a team post
 * who took away the tick for it. `null` when the export can run without asking.
 */
export function exportQuestion(
  kind: EinteilungExportKind,
  draft: boolean,
  withdrawn: number
): { title: string; message: string; confirmLabel: string; tone: 'neutral' } | null {
  if (!draft && withdrawn === 0) return null;
  const what = kind === 'bild' ? 'Das Bild' : 'Das PDF';
  const one = withdrawn === 1;
  const message = [
    draft &&
      `Die Einteilung ist noch nicht gespeichert. ${what} zeigt den Entwurf, wie er gerade hier steht.`,
    withdrawn > 0 &&
      `${one ? 'Eine Person ist' : `${withdrawn} Personen sind`} eingeteilt, ${one ? 'hat' : 'haben'} den Haken aber entfernt und ${one ? 'steht' : 'stehen'} trotzdem drauf.`,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    title: draft ? 'Ungespeicherten Stand exportieren?' : 'Trotzdem exportieren?',
    message,
    confirmLabel: 'Trotzdem exportieren',
    tone: 'neutral',
  };
}
