import type { BelegCheck } from 'api/lib/beleg-check-model';
import type { BelegArt, StaffBeleg } from 'api/lib/beleg-model';
import type { Kostenstelle } from 'api/lib/kostenstellen-model';
import { request } from '../../connection/api';
import { downloadFile, pickImage } from '../../platform/files';
import type { Action, Load, Row } from '../model';
import { euro } from './format';
import { emptyReceipt, receiptFields, receiptPatch } from './receipt-form';

export const receiptsPath = '/api/intern/pflege/belege';

export function downloadAction(label: string, path: string, name: string, mime: string): Action {
  return {
    label,
    run: async () => await downloadFile(path, name, mime) ? 'Datei gespeichert.' : 'Speichern abgebrochen.',
  };
}

export function receiptImages(receipt: StaffBeleg): Action[] {
  const path = `${receiptsPath}/${encodeURIComponent(receipt.id)}/foto`;
  const name = `Beleg-${receipt.id}`;
  if (!receipt.hasImage) return [];
  return [
    downloadAction(receipt.isPdf ? 'Beleg als PDF' : 'Belegfoto speichern', `${path}?download=1`,
      name + (receipt.isPdf ? '.pdf' : '.jpg'), receipt.isPdf ? 'application/pdf' : 'image/jpeg'),
    ...(receipt.hasOriginal ? [downloadAction('Originalfoto speichern', `${path}?original=1&download=1`,
      `${name}-Original.jpg`, 'image/jpeg')] : []),
  ];
}

export function campflowImage(receiptNo: string, page = 1): Action {
  return downloadAction(page === 1 ? 'Belegbild speichern' : `Seite ${page} speichern`,
    `/api/intern/abrechnung/belege/${encodeURIComponent(receiptNo)}/bild?page=${page}`,
    `Beleg-${receiptNo}-${page}.png`, 'image/png');
}

export function checkRows(check: BelegCheck | null): Row[] {
  if (!check) return [];
  return [
    ...check.issues.map((subtitle) => ({ title: 'Hinweis der Belegprüfung', subtitle })),
    ...check.restrictedItems.map((subtitle) => ({ title: 'Position für die Kasse', subtitle })),
  ];
}

export function createReceipt(art: BelegArt, reload: Load): Action {
  return {
    direct: true,
    label: art === 'Ausgabe' ? 'Beleg einreichen' : 'Einnahme einreichen',
    run: async () => {
      const photo = await pickImage();
      if (!photo) return 'Fotoauswahl abgebrochen.';
      const [checkResult, units] = await Promise.all([
        request<{ check: BelegCheck | null }>(`${receiptsPath}/pruefung`, {
          method: 'POST', body: { pages: [photo] },
        }).catch(() => null),
        request<Kostenstelle[]>('/api/intern/kostenstellen').catch(() => []),
      ]);
      const check = checkResult?.check;
      const initial = {
        ...emptyReceipt(art),
        ...(check?.shop ? { shop: check.shop } : {}),
        ...(check?.date ? { date: check.date } : {}),
        ...(check?.amountCent ? { amountCent: check.amountCent } : {}),
      };
      return {
        title: art === 'Ausgabe' ? 'Beleg einreichen' : 'Einnahme einreichen',
        rows: checkRows(check ?? null),
        empty: '',
        reload,
        actions: [{
          label: 'Belegdaten eingeben',
          fields: receiptFields(initial, true),
          run: async (values) => {
            const details = receiptPatch(initial, values, 'Eingereicht');
            const unit = units.find(({ name }) => name.toLocaleLowerCase('de') === details.kostenstelle.toLocaleLowerCase('de'));
            if (unit?.archived) throw new Error('Diese Kostenstelle ist archiviert. Bitte wähle eine andere.');
            await request(receiptsPath, { method: 'POST', body: { ...details, photo } });
            return 'Beleg eingereicht.';
          },
        }],
      };
    },
  };
}

export function replacePhoto(receipt: StaffBeleg): Action {
  return {
    label: receipt.hasImage ? 'Belegfoto ersetzen' : 'Belegfoto hinzufügen',
    run: async () => {
      const photo = await pickImage();
      if (!photo) return 'Fotoauswahl abgebrochen.';
      await request(`${receiptsPath}/${encodeURIComponent(receipt.id)}/foto`, {
        method: 'PUT', etag: receipt.etag, body: { photo },
      });
      return 'Belegfoto gespeichert.';
    },
  };
}
