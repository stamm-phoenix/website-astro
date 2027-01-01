import type { BlogEntry, BlogListEntry } from 'api/lib/blog-read';
import type { BlogWorkflow } from 'api/lib/blog-workflow-model';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { asHtml, dateInput, day, plainHtml } from './text';

const base = '/api/intern/pflege/blog';
const labels: Record<BlogWorkflow['state'], string> = {
  draft: 'Entwurf', review: 'Im Review', approved: 'Freigegeben', published: 'Veröffentlicht',
};

function draft(entry?: BlogEntry): Action {
  const text = plainHtml(entry?.content ?? '');
  const canEditText = !entry || !entry.content || entry.content === asHtml(text);
  return {
    label: !entry ? 'Entwurf anlegen' : canEditText ? 'Entwurf bearbeiten' : 'Titel und Datum bearbeiten',
    fields: [
      { key: 'title', label: 'Titel', initial: entry?.title, required: true },
      { key: 'date', label: 'Datum · JJJJ-MM-TT', initial: entry?.date, required: true },
      ...(canEditText ? [{ key: 'text', label: 'Beitrag', initial: text, multiline: true }] : []),
    ],
    async run(values) {
      await request(entry ? `${base}/${encodeURIComponent(entry.id)}` : base, {
        method: entry ? 'PATCH' : 'POST',
        body: {
          ...(entry ? { etag: entry.etag } : {}),
          title: values.title.trim(), date: dateInput(values.date), published: false,
          content: canEditText ? asHtml(values.text.trim()) : entry?.content,
        },
      });
      return entry ? 'Entwurf gespeichert.' : 'Entwurf angelegt.';
    },
  };
}

function transition(
  entry: BlogEntry,
  action: 'submit' | 'return' | 'approve' | 'publish' | 'unpublish',
  label: string,
  confirm: string,
  result: string,
): Action {
  return {
    label, confirm,
    fields: action === 'return' ? [{ key: 'feedback', label: 'Rückmeldung', required: true, multiline: true }] : undefined,
    async run(values) {
      await request(`${base}/${encodeURIComponent(entry.id)}`, {
        method: 'PATCH',
        body: { action, etag: entry.etag, ...(action === 'return' ? { feedback: values.feedback.trim() } : {}) },
      });
      return result;
    },
  };
}

async function blogDetail(id: string, userId: string): Promise<Section> {
  const entry = await request<BlogEntry>(`${base}/${encodeURIComponent(id)}`);
  const { workflow } = entry;
  const actions: Action[] = [];
  if (workflow.state === 'draft') {
    actions.push(draft(entry), transition(entry, 'submit', 'Zum Review geben', 'Eine andere Person kann den Entwurf anschließend prüfen.', 'Entwurf ins Review gegeben.'));
  } else if (workflow.state === 'review' && workflow.submitted?.by !== userId) {
    actions.push(
      transition(entry, 'approve', 'Freigeben', 'Gib den Beitrag zur Veröffentlichung frei.', 'Beitrag freigegeben.'),
      transition(entry, 'return', 'Zurückgeben', 'Der Beitrag wird wieder zum Entwurf.', 'Beitrag zurückgegeben.'),
    );
  } else if (workflow.state === 'approved') {
    actions.push(transition(entry, 'publish', 'Veröffentlichen', 'Der Beitrag erscheint öffentlich auf der Website.', 'Beitrag veröffentlicht.'));
  } else if (workflow.state === 'published') {
    actions.push(transition(entry, 'unpublish', 'Veröffentlichung zurücknehmen', 'Der Beitrag wird auf der Website ausgeblendet und wieder zum Entwurf.', 'Veröffentlichung zurückgenommen.'));
  }
  return {
    reload: () => blogDetail(id, userId),
    title: entry.title,
    description: [
      [labels[workflow.state], day(entry.date)].filter(Boolean).join(' · '),
      plainHtml(entry.content) || 'Noch kein Beitragstext.',
    ].join('\n\n'),
    actions,
    rows: [
      ...(workflow.feedback ? [{ title: 'Rückmeldung', detail: workflow.feedback }] : []),
      ...entry.images.map((image, index) => ({ title: index === 0 ? 'Titelbild' : `Bild ${index + 1}`, detail: image.alt || undefined })),
    ],
  };
}

export async function blog(userId: string): Promise<Section> {
  const items = await request<BlogListEntry[]>(base);
  return {
    empty: 'Keine Blogbeiträge.',
    actions: [draft()],
    rows: items.map((item) => ({
      title: item.title,
      subtitle: [day(item.date), labels[item.workflow.state]].filter(Boolean).join(' · '),
      open: () => blogDetail(item.id, userId),
    })),
  };
}
