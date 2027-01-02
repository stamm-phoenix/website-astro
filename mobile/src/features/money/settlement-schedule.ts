import type { Abrechnung } from 'api/lib/abrechnung';
import type { ZeitBlock, ZeitplanTag } from 'api/lib/abrechnung-session';
import type { GelesenerZeitplan } from 'api/lib/kurzbeschreibung-zeitplan';
import { request } from '../../connection/api';
import { formatZeit, mitAktionTagen, nachUhrzeit, neueBlockId, tagTitel, zeitplanTage } from '../../modules/generated/web/src/lib/kurzbeschreibung';
import { pickImage } from '../../platform/files';
import type { Action, Section } from '../model';
import { validDay } from './format';
import { pdfAction } from '../pdf';
import { sessionEditor, time } from './settlement-session';
import type { SessionEditor } from './settlement-session';

function saveDays(editor: SessionEditor, tage: ZeitplanTag[]): Promise<string> {
  const { session } = editor.saved;
  return editor.save({ ...session, kurzbeschreibung: { ...session.kurzbeschreibung, tage } });
}

function blockAction(days: ZeitplanTag[], day: ZeitplanTag, editor: SessionEditor, block?: ZeitBlock): Action {
  return {
    label: block ? 'Programmpunkt bearbeiten' : 'Programmpunkt hinzufügen',
    fields: [
      { key: 'text', label: 'Programmpunkt', initial: block?.text, required: true },
      { key: 'von', label: 'Beginn', initial: block?.von, placeholder: 'SS:MM' },
      { key: 'bis', label: 'Ende', initial: block?.bis, placeholder: 'SS:MM' },
    ],
    run: (values) => {
      const text = values.text?.trim() ?? '';
      if (!text || text.length > 200) throw new Error('Bitte gib einen Programmpunkt mit bis zu 200 Zeichen an.');
      const next = { id: block?.id ?? neueBlockId(), text, von: time(values.von), bis: time(values.bis) };
      const bloecke = block ? day.bloecke.map((entry) => entry.id === block.id ? next : entry) : [...day.bloecke, next];
      return saveDays(editor, days.map((entry) => entry === day ? { ...day, bloecke } : entry));
    },
  };
}

function importedPlan(path: string, data: Abrechnung, editor: SessionEditor, photo: boolean): Action {
  const label = photo ? 'Zeitplan aus Foto übernehmen' : 'Zeitplan in eigenen Worten beschreiben';
  return {
    label,
    fields: photo ? undefined : [{ key: 'plan', label: 'Ablauf der Aktion', required: true, multiline: true }],
    run: async ({ plan }) => {
      const text = plan?.trim() ?? '';
      if (!photo && (!text || text.length > 10_000)) throw new Error('Bitte beschreibe den Ablauf mit bis zu 10.000 Zeichen.');
      const image = photo ? await pickImage() : null;
      if (photo && !image) return 'Fotoauswahl abgebrochen.';
      const result = await request<{ available: boolean; zeitplan: GelesenerZeitplan | null }>(`${path}/zeitplan`, {
        method: 'POST',
        body: image ? { bilder: [image] } : { freitext: text },
        signal: AbortSignal.timeout(85_000),
      });
      if (!result.available) throw new Error('Die automatische Übernahme ist gerade nicht verfügbar.');
      const parsed = result.zeitplan;
      if (!parsed) throw new Error('Es wurde kein Zeitplan erkannt.');
      const { session } = editor.saved;
      const tage = mitAktionTagen(parsed.tage, data.event.start_date, data.event.end_date);
      const einleitung = session.kurzbeschreibung.einleitung.trim() || parsed.einleitung || '';
      return {
        title: 'Erkannter Zeitplan',
        description: parsed.ausgelassen ? `${parsed.ausgelassen} Programmpunkte konnten nicht übernommen werden.` : undefined,
        reload: () => scheduleSection(path, data),
        rows: tage.flatMap((day) => day.bloecke.map((block) => ({
          title: block.text, subtitle: `${tagTitel(day.datum)} · ${formatZeit(block)}`,
        }))),
        actions: [{
          label: 'Zeitplan übernehmen',
          confirm: session.kurzbeschreibung.tage.some((day) => day.bloecke.length > 0) ? 'Vorhandenen Zeitplan ersetzen?' : undefined,
          run: () => editor.save({ ...session, kurzbeschreibung: { einleitung, tage } }),
        }],
      };
    },
  };
}

export async function scheduleSection(path: string, data: Abrechnung, dayId?: string): Promise<Section> {
  const editor = await sessionEditor(path);
  const { session } = editor.saved;
  const { kurzbeschreibung } = session;
  const days = zeitplanTage(kurzbeschreibung, data.event.start_date, data.event.end_date);
  const day = days.find(({ datum }) => datum === dayId);
  if (day) return {
    title: tagTitel(day.datum),
    reload: () => scheduleSection(path, data, dayId),
    rows: day.bloecke.map((block) => ({
      title: block.text,
      subtitle: formatZeit(block),
      actions: editor.editable ? [
        blockAction(days, day, editor, block),
        ...(days.some((entry) => entry !== day && entry.bloecke.length < 30) ? [{
          label: 'Programmpunkt verschieben',
          fields: [{
            key: 'day', label: 'Zieltag', required: true,
            choices: days.filter((entry) => entry !== day && entry.bloecke.length < 30)
              .map(({ datum }) => ({ value: datum, label: tagTitel(datum) })),
          }],
          run: ({ day: target }: Record<string, string>) => {
            if (!days.some((entry) => entry !== day && entry.datum === target && entry.bloecke.length < 30)) {
              throw new Error('Bitte wähle einen anderen Tag mit Platz für den Programmpunkt.');
            }
            return saveDays(editor, days.map((entry) => {
              if (entry === day) return { ...entry, bloecke: entry.bloecke.filter(({ id }) => id !== block.id) };
              if (entry.datum === target) return { ...entry, bloecke: [...entry.bloecke, block] };
              return entry;
            }));
          },
        }] : []),
        {
          label: 'Programmpunkt entfernen',
          confirm: 'Programmpunkt entfernen?',
          run: () => saveDays(editor, days.map((entry) => entry === day
            ? { ...day, bloecke: day.bloecke.filter(({ id }) => id !== block.id) } : entry)),
        },
      ] : [],
    })),
    empty: 'Keine Programmpunkte eingetragen.',
    actions: editor.editable ? [
      ...(day.bloecke.length < 30 ? [blockAction(days, day, editor)] : []),
      ...(day.bloecke.length > 1 ? [{
        label: 'Nach Uhrzeit sortieren',
        run: () => saveDays(editor, days.map((entry) => entry === day
          ? { ...day, bloecke: nachUhrzeit(day.bloecke) } : entry)),
      }] : []),
      {
        label: 'Tag entfernen',
        confirm: 'Diesen Tag mit seinen Programmpunkten aus dem Zeitplan entfernen?',
        run: () => saveDays(editor, days.filter((entry) => entry !== day)),
      },
    ] : [],
  };
  return {
    title: 'Kurzbeschreibung',
    reload: () => scheduleSection(path, data),
    rows: [
      ...(kurzbeschreibung.einleitung ? [{ title: 'Ziel der Aktion', subtitle: kurzbeschreibung.einleitung }] : []),
      ...days.map(({ datum, bloecke }) => ({ title: tagTitel(datum), detail: String(bloecke.length),
        open: () => scheduleSection(path, data, datum) })),
    ],
    actions: [
      ...(editor.editable ? [
        {
          label: 'Ziel der Aktion bearbeiten',
          fields: [{ key: 'intro', label: 'Ziel der Aktion', initial: kurzbeschreibung.einleitung, multiline: true }],
          run: ({ intro }: Record<string, string>) => {
            const einleitung = intro?.trim() ?? '';
            if (einleitung.length > 2000) throw new Error('Das Ziel der Aktion darf höchstens 2.000 Zeichen lang sein.');
            return editor.save({ ...session, kurzbeschreibung: { ...kurzbeschreibung, einleitung } });
          },
        },
        ...(days.length < 31 ? [{
          label: 'Tag hinzufügen',
          fields: [{ key: 'day', label: 'Datum', required: true, placeholder: 'JJJJ-MM-TT' }],
          run: ({ day }: Record<string, string>) => {
            const datum = day?.trim() ?? '';
            if (!validDay(datum, '9999-12-31')) throw new Error('Bitte gib ein gültiges Datum ein.');
            if (days.some((entry) => entry.datum === datum)) throw new Error('Dieser Tag ist bereits im Zeitplan enthalten.');
            return saveDays(editor, [...days, { datum, bloecke: [] }].sort((a, b) => a.datum.localeCompare(b.datum)));
          },
        }] : []),
        importedPlan(path, data, editor, false), importedPlan(path, data, editor, true),
      ] : []),
      pdfAction('Kurzbeschreibung als PDF', 'Kurzbeschreibung', `Kurzbeschreibung-${data.event.title}`,
        [data.event.title, '', kurzbeschreibung.einleitung, '', ...days.flatMap(({ datum, bloecke }) =>
          [tagTitel(datum), ...bloecke.map((block) => `${formatZeit(block)} ${block.text}`.trim()), ''])]),
    ],
  };
}
