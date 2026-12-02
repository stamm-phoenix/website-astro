// PDF of the Sphären as the page shows them: an overview of the Sphären, then each one with the
// Kostenstellen that have bookings in it, e.g. for the Kassenprüfung or the Steuererklärung.
import { formatDateTime, formatEuro } from './format';
import { gesamt, SORTIERUNGEN } from './kostenstellen';
import type { KostenstellenAnsicht, KostenstellenSortierung } from './kostenstellen';
import { pdfFileName } from './pdfBasis';
import { downloadReportPdf } from './pdfTabelle';
import type { PdfReport, PdfSection } from './pdfTabelle';
import type { SphaereStatistik } from './sphaeren';
import type { KostenstellenSummen } from '../../../api/lib/kostenstellen-model';

const ANSICHT: Record<KostenstellenAnsicht, string> = {
  aktuell: 'Aktuelle Kostenstellen',
  archiviert: 'Archivierte Kostenstellen',
  alle: 'Alle Kostenstellen',
};

const AMOUNT_COLUMNS = [
  'Buchungen',
  'Einnahmen',
  'Ausgaben',
  'Saldo',
  'Offene Einnahmen',
  'Offene Ausgaben',
];

/** An open amount stays empty when there is none, so the open ones stand out. */
const offen = (cent: number): string => (cent === 0 ? '' : formatEuro(cent));

function amounts(summen: KostenstellenSummen): string[] {
  return [
    summen.bookings.toLocaleString('de-DE'),
    formatEuro(summen.incomeCent),
    formatEuro(summen.expensesCent),
    formatEuro(summen.balanceCent),
    offen(summen.openIncomeCent),
    offen(summen.openExpensesCent),
  ];
}

export interface SphaerenPdfInput {
  /** The Sphären as shown: from the filtered Kostenstellen, with the sums of the chosen year. */
  sphaeren: SphaereStatistik[];
  ansicht: KostenstellenAnsicht;
  jahr: number | null;
  sortierung: KostenstellenSortierung;
  loadedAt: string;
}

export function sphaerenPdf(input: SphaerenPdfInput): PdfReport {
  const summe = gesamt(input.sphaeren);
  const notes = [
    [
      ANSICHT[input.ansicht],
      input.jahr === null ? 'alle Jahre' : `nur Buchungen aus ${input.jahr}`,
      `Sortierung: ${SORTIERUNGEN.find((s) => s.value === input.sortierung)?.label ?? 'Name'}`,
    ].join(' · '),
  ];
  const overview: PdfSection = {
    heading: 'Übersicht',
    columns: ['Sphäre', ...AMOUNT_COLUMNS],
    rows: input.sphaeren.map((s) => [s.name, ...amounts(s)]),
    foot: [['Summe', ...amounts(summe)]],
    alignRight: [1, 2, 3, 4, 5, 6],
    widths: { 1: 22, 2: 30, 3: 30, 4: 30, 5: 30, 6: 30 },
  };
  const details = input.sphaeren.map((s): PdfSection => {
    if (s.kostenstellen.length === 0)
      return { heading: s.name, lines: ['Keine Buchungen in dieser Sphäre.'] };
    return {
      heading: s.name,
      columns: ['Kostenstelle', 'Kategorien', ...AMOUNT_COLUMNS],
      rows: s.kostenstellen.map((k) => [
        `${k.name}${k.archived ? ' (archiviert)' : ''}`,
        k.kategorien.join(', '),
        ...amounts(k),
      ]),
      foot: [['Summe', '', ...amounts(s)]],
      alignRight: [2, 3, 4, 5, 6, 7],
      widths: { 1: 40, 2: 20, 3: 26, 4: 26, 5: 26, 6: 30, 7: 30 },
    };
  });
  return {
    title: input.jahr === null ? 'Sphären' : `Sphären ${input.jahr}`,
    subtitle: `Saldo ${formatEuro(summe.balanceCent)} · Stand aus CampFlow: ${formatDateTime(input.loadedAt)} Uhr`,
    notes,
    landscape: true,
    sections: [overview, ...details],
    fileName: pdfFileName('Sphären', input.jahr === null ? '' : String(input.jahr)),
  };
}

export async function downloadSphaeren(input: SphaerenPdfInput): Promise<void> {
  await downloadReportPdf(sphaerenPdf(input));
}
