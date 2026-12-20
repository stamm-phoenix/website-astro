import type { AbrechnungSession } from './abrechnungStore.svelte';
import { formatEventRange } from './campflowFields';
import { berlinDay } from './format';
import { kurzbeschreibungPdfData } from './kurzbeschreibung';
import type { ZeitplanTag } from './kurzbeschreibung';
import { pdfFileName } from './pdfBasis';
import type { Abrechnung } from './types/abrechnung';
import { fetchVorstand, vorstandStore } from './vorstandStore.svelte';
/**
 * Builds the PDF of the Kurzbeschreibung of an Aktion in the browser and downloads it. `current` is
 * read after the waits, so a reset or a replaced Zeitplan meanwhile is not in the PDF.
 */
/** `current` is read after the waits, so a reset or a replaced Zeitplan meanwhile is not in the PDF. */
export async function downloadKurzbeschreibung(
  current: () => {
    event: Abrechnung['event'];
    kurz: AbrechnungSession['kurzbeschreibung'];
    tage: ZeitplanTag[];
  }
): Promise<void> {
  if (!vorstandStore.data) await fetchVorstand();
  const { downloadKurzbeschreibungPdf } = await import('./kurzbeschreibungPdf');
  const { event, kurz, tage } = current();
  await downloadKurzbeschreibungPdf(
    kurzbeschreibungPdfData(
      event.title,
      // The days in Berlin, as the days of the Zeitplan (`aktionTage`)
      formatEventRange({
        start_date: berlinDay(event.start_date),
        end_date: berlinDay(event.end_date),
      }),
      kurz,
      tage,
      vorstandStore.data ?? []
    ),
    pdfFileName('Kurzbeschreibung', event.title)
  );
}
