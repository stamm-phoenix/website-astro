import type { BlogEntry } from 'api/lib/blog-read';
import type { ContentReviewItem, ContentReviewKind } from 'api/lib/content-review-model';
import type { StaffQuestionAndAnswer } from 'api/lib/qa-model';
import type { StoredDownload } from 'api/lib/downloads';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { asHtml, day, plainHtml } from './text';

const reviewPath = '/api/intern/pflege/content-review';
const faqPath = '/api/intern/pflege/qa';
const downloadPath = '/api/intern/pflege/downloads';
const kinds: Record<ContentReviewKind, string> = {
  blog: 'Blog', faq: 'Fragen & Antworten', gruppenstunde: 'Gruppenstunden',
  leitende: 'Leitende', aktion: 'Aktionen', download: 'Downloads',
};

async function reviewItem(kind: ContentReviewKind, id: string): Promise<Section> {
  const [items, content] = await Promise.all([
    request<ContentReviewItem[]>(reviewPath),
    reviewContent(kind, id),
  ]);
  const item = items.find((review) => review.kind === kind && review.id === id);
  if (!item) throw new Error('Diesen Inhalt gibt es nicht mehr.');
  const stale = content && item.etag !== content.etag;
  return {
    reload: () => reviewItem(kind, id),
    title: item.title,
    description: stale
      ? 'Die Versionen stimmen nicht überein. Aktualisiere die Ansicht vor der Prüfung.\n\n' + content.text
      : content?.text,
    rows: [
      { title: 'Bereich', detail: kinds[item.kind] },
      { title: 'Geändert', detail: day(item.updatedAt) || 'Unbekannt' },
      { title: 'Zuletzt geprüft', detail: day(item.reviewedAt) || 'Noch nicht geprüft' },
    ],
    actions: !stale && (item.changedSinceReview || !item.reviewedAt) ? [{
      label: 'Als geprüft markieren',
      confirm: 'Bestätige, dass du den aktuellen Inhalt geprüft hast.',
      async run() {
        await request(`${reviewPath}/${item.kind}/${encodeURIComponent(item.id)}`, {
          method: 'POST', body: { etag: item.etag },
        });
        return 'Prüfung gespeichert.';
      },
    }] : [],
  };
}

async function reviewContent(kind: ContentReviewKind, id: string): Promise<{ text: string; etag: string } | undefined> {
  if (kind === 'blog') {
    const entry = await request<BlogEntry>(`/api/intern/pflege/blog/${encodeURIComponent(id)}`);
    return { text: plainHtml(entry.content), etag: entry.etag };
  }
  if (kind === 'faq') {
    const { items } = await request<{ items: StaffQuestionAndAnswer[] }>(faqPath);
    const item = items.find((question) => question.id === id);
    if (item) return { text: plainHtml(item.answer), etag: item.etag };
  }
  return undefined;
}

export async function editorial(): Promise<Section> {
  const items = await request<ContentReviewItem[]>(reviewPath);
  return {
    empty: 'Keine Inhalte zur Sichtung.',
    rows: items.map((item) => ({
      title: item.title,
      subtitle: [kinds[item.kind], item.changedSinceReview ? 'Seit der Prüfung geändert' : item.reviewedAt ? 'Geprüft' : 'Noch nicht geprüft'].join(' · '),
      open: () => reviewItem(item.kind, item.id),
    })),
  };
}

function editFaq(item?: StaffQuestionAndAnswer): Action {
  const answer = plainHtml(item?.answer ?? '');
  return {
    label: item ? 'Frage bearbeiten' : 'Frage anlegen',
    confirm: 'Veröffentlichte Fragen erscheinen auf der Website. Geänderter Antworttext wird als einfacher Text gespeichert.',
    fields: [
      { key: 'question', label: 'Frage', initial: item?.question, required: true },
      { key: 'category', label: 'Thema', initial: item?.category, placeholder: 'Allgemein' },
      { key: 'answer', label: 'Antwort', initial: answer, multiline: true },
      {
        key: 'status', label: 'Sichtbarkeit', initial: item?.published ? 'public' : 'draft',
        choices: [{ label: 'Entwurf', value: 'draft' }, { label: 'Veröffentlicht', value: 'public' }],
      },
    ],
    async run(values) {
      const published = values.status === 'public';
      if (published && !values.answer.trim()) throw new Error('Gib vor dem Veröffentlichen eine Antwort ein.');
      if (values.answer.length > 5000) throw new Error('Die Antwort darf höchstens 5000 Zeichen lang sein.');
      await request(item ? `${faqPath}/${encodeURIComponent(item.id)}` : faqPath, {
        method: item ? 'PATCH' : 'POST',
        body: {
          ...(item ? { etag: item.etag } : {}),
          question: values.question.trim(), category: values.category.trim(), published,
          answer: item && values.answer === answer ? item.answer : asHtml(values.answer.trim()),
        },
      });
      return 'Frage gespeichert.';
    },
  };
}

async function faqDetail(id: string): Promise<Section> {
  const { items } = await request<{ items: StaffQuestionAndAnswer[] }>(faqPath);
  const item = items.find((question) => question.id === id);
  if (!item) throw new Error('Diese Frage gibt es nicht mehr.');
  return {
    reload: () => faqDetail(id),
    title: item.question,
    description: plainHtml(item.answer) || 'Noch keine Antwort.',
    rows: [],
    actions: [editFaq(item)],
  };
}

export async function faq(): Promise<Section> {
  const { items } = await request<{ items: StaffQuestionAndAnswer[] }>(faqPath);
  return {
    empty: 'Keine Fragen und Antworten.',
    actions: [editFaq()],
    rows: items.map((item) => ({
      title: item.question,
      subtitle: `${item.category} · ${item.published ? 'Veröffentlicht' : 'Entwurf'}`,
      open: () => faqDetail(item.id),
    })),
  };
}

type Download = Omit<StoredDownload, 'createdBy' | 'createdAt'>;

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function rename(file: Download): Action {
  return {
    label: 'Name und Thema ändern',
    fields: [
      { key: 'name', label: 'Dateiname mit Endung', initial: file.fileName, required: true },
      { key: 'category', label: 'Thema', initial: file.category },
    ],
    async run(values) {
      await request(`${downloadPath}/${encodeURIComponent(file.id)}`, {
        method: 'PATCH',
        body: { etag: file.etag, fileName: values.name.trim(), category: values.category.trim() },
      });
      return 'Dateiangaben gespeichert.';
    },
  };
}

async function downloadDetail(id: string): Promise<Section> {
  const items = await request<Download[]>(downloadPath);
  const file = items.find((item) => item.id === id);
  if (!file) throw new Error('Diese Datei gibt es nicht mehr.');
  return {
    reload: () => downloadDetail(id),
    title: file.fileName,
    rows: [
      { title: 'Thema', detail: file.category || 'Kein Thema' },
      { title: 'Größe', detail: fileSize(file.size) },
      { title: 'Zuletzt geändert', detail: day(file.lastModifiedAt) || 'Unbekannt' },
    ],
    actions: [rename(file)],
  };
}

export async function downloads(): Promise<Section> {
  const items = await request<Download[]>(downloadPath);
  return {
    empty: 'Keine Downloads.',
    rows: items.map((file) => ({
      title: file.fileName,
      subtitle: [file.category, fileSize(file.size)].filter(Boolean).join(' · '),
      open: () => downloadDetail(file.id),
    })),
  };
}
