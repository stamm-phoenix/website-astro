import type { ProblemLabel, ProblemStatus, StaffProblemMeldung } from 'api/lib/problemmeldung-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { day } from './text';

const base = '/api/intern/pflege/problemmeldungen';
const statuses: Record<ProblemStatus, string> = {
  neu: 'Neu', in_pruefung: 'In Prüfung', verworfen: 'Verworfen', uebermittelt: 'An GitHub gesendet',
};
const verdicts = { spam: 'Spam', plausibel: 'Plausibel', unklar: 'Unklar' };
interface ReportList {
  items: StaffProblemMeldung[];
  labels: { id: ProblemLabel; label: string }[];
  maxLength: { title: number; body: number };
  github?: { unavailable?: 'preview' | 'not-configured' | null };
}

function reportActions(item: StaffProblemMeldung, config: ReportList): Action[] {
  if ((item.status !== 'neu' && item.status !== 'in_pruefung') || item.github.number) return [];
  const path = `${base}/${encodeURIComponent(item.id)}`;
  const forward: Action[] = !config.github?.unavailable &&
    (item.github.pending || (item.draft.title.trim() && item.draft.body.trim())) ? [{
    label: item.github.pending ? 'Weitergabe erneut prüfen' : 'An die Technik weitergeben',
    confirm: item.github.pending
      ? 'Die API prüft, ob die gespeicherte Meldung bereits weitergegeben wurde.'
      : 'Der gespeicherte Entwurf wird als GitHub-Issue weitergegeben.',
    async run() {
      const { found } = await request<{ found: boolean }>(`${path}/github`, {
        method: 'POST', body: { etag: item.etag },
      });
      return found ? 'Die Meldung wurde bereits weitergegeben.' : 'An die Technik weitergegeben.';
    },
  }] : [];
  if (item.github.pending) return forward;
  return [
    ...forward,
    ...(['offen', 'fehler', 'nicht_eingerichtet'].includes(item.ai.status) ? [{
      label: 'Noch einmal einschätzen',
      async run() {
        await request(`${path}/bewerten`, { method: 'POST', body: {} });
        return 'Einschätzung aktualisiert.';
      },
    }] : []),
    {
      label: 'Entwurf bearbeiten',
      fields: [
        { key: 'title', label: 'Titel', initial: item.draft.title, required: true },
        { key: 'body', label: 'Entwurfstext', initial: item.draft.body, required: true, multiline: true },
        { key: 'label', label: 'Kategorie', initial: item.draft.label, choices: config.labels.map(({ id, label }) => ({ label, value: id })) },
      ],
      async run(values) {
        const title = values.title.trim();
        const body = values.body.trim();
        if (title.length > config.maxLength.title || body.length > config.maxLength.body) {
          throw new Error(`Der Titel darf ${config.maxLength.title} Zeichen haben, der Text ${config.maxLength.body} Zeichen.`);
        }
        await request(path, { method: 'PATCH', body: { title, body, label: values.label, etag: item.etag } });
        return 'Entwurf gespeichert.';
      },
    },
    {
      label: 'Meldung verwerfen',
      confirm: 'Die Meldung wird verworfen. Die Kontaktadresse wird gelöscht.',
      fields: [{ key: 'reason', label: 'Grund', multiline: true }],
      async run(values) {
        const reason = values.reason.trim();
        if (reason.length > 500) throw new Error('Der Grund darf höchstens 500 Zeichen lang sein.');
        await request(`${path}/verwerfen`, { method: 'POST', body: { etag: item.etag, reason } });
        return 'Meldung verworfen.';
      },
    },
  ];
}

async function loadReport(id: string): Promise<Section> {
  const data = await request<ReportList>(base);
  const item = data.items.find((report) => report.id === id);
  if (!item) throw new Error('Diese Meldung ist nicht mehr verfügbar.');
  return reportDetail(item, data);
}

function reportDetail(item: StaffProblemMeldung, config: ReportList): Section {
  const rows: Row[] = [{ title: 'Beschreibung', detail: item.description }];
  if (item.steps) rows.push({ title: 'Schritte', detail: item.steps });
  if (item.expected) rows.push({ title: 'Erwartetes Ergebnis', detail: item.expected });
  const context = item.context;
  const technical = [
    ['Seite', context.page], ['Modul', context.module], ['Fehlercode', context.errorCode],
    ['HTTP-Status', context.httpStatus], ['Anfrage', context.action], ['Korrelation', context.correlationId],
    ['Version', context.appVersion], ['Browser', context.browser], ['Fenstergröße', context.viewport],
  ].filter(([, value]) => value).map(([title, detail]) => ({ title: String(title), detail: String(detail) }));
  if (technical.length) rows.push({
    title: 'Technische Angaben',
    open: async () => ({ title: 'Technische Angaben', rows: technical }),
  });
  if (item.contact) rows.push({ title: 'Kontakt für Rückfragen', detail: item.contact });
  if (item.ai.verdict) rows.push({ title: `Einschätzung · ${verdicts[item.ai.verdict]}`, detail: item.ai.reason });
  if (item.draft.title || item.draft.body) rows.push({ title: item.draft.title || 'Entwurf', detail: item.draft.body });
  if (item.discardReason) rows.push({ title: 'Grund', detail: item.discardReason });
  if (item.github.number) rows.push({ title: `GitHub-Issue #${item.github.number}` });
  return {
    reload: () => loadReport(item.id),
    title: `Problemmeldung PM-${item.id}`,
    description: [statuses[item.status], day(item.createdAt)].filter(Boolean).join(' · '),
    actions: reportActions(item, config),
    rows,
  };
}

export async function reports(filter = 'alle'): Promise<Section> {
  const data = await request<ReportList>(base);
  return {
    reload: () => reports(filter),
    empty: 'Keine Problemmeldungen.',
    actions: [{
      label: 'Meldungen filtern',
      fields: [{ key: 'status', label: 'Stand', initial: filter, choices: [
        { label: 'Alle', value: 'alle' }, { label: 'Offen', value: 'offen' },
        ...Object.entries(statuses).map(([value, label]) => ({ label, value })),
      ] }],
      async run(values) { return reports(values.status); },
    }],
    rows: data.items.filter((item) => filter === 'alle' || filter === item.status ||
      (filter === 'offen' && (item.status === 'neu' || item.status === 'in_pruefung'))).map((item) => ({
      title: item.draft.title || `Problemmeldung PM-${item.id}`,
      subtitle: [statuses[item.status], day(item.createdAt)].filter(Boolean).join(' · '),
      detail: item.description.length > 160 ? `${item.description.slice(0, 157)}…` : item.description,
      open: () => loadReport(item.id),
    })),
  };
}
