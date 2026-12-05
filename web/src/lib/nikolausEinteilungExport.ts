/** Export of the Einteilung as shown: a compact PNG, e.g. for a messenger group, or a PDF. */
import { saveFile } from './api';
import { formatShortDate } from './nikolausAdmin';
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
  const stand = now.toLocaleString('de-DE', {
    day: 'numeric',
    month: 'numeric',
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
      formatShortDate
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
