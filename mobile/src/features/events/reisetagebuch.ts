import type { ReiseTagebuch, ReiseTagebuchKarte } from 'api/lib/reisetagebuch-model';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { count, day, dayRange, join } from './labels';
import { postEditor, postSection, postTitle } from './reise-beitrag';

const root = '/api/intern/reisetagebuch';
const roles = { besitzer: 'Besitzer*in', autor: 'Co-Autor*in', besucher: 'Besucher*in' };

function diaryEditor(current?: ReiseTagebuch): Action {
  return {
    label: current ? 'Tagebuch bearbeiten' : 'Tagebuch erstellen',
    fields: [
      { key: 'title', label: 'Titel', initial: current?.titel, required: true },
      { key: 'description', label: 'Beschreibung', initial: current?.beschreibung, multiline: true },
    ],
    run: async ({ title, description }) => {
      const titel = title?.trim() ?? '';
      const beschreibung = description?.trim() ?? '';
      if (!titel || titel.length > 200) throw new Error('Bitte gib einen Titel mit bis zu 200 Zeichen ein.');
      if (beschreibung.length > 2000) throw new Error('Die Beschreibung darf höchstens 2.000 Zeichen lang sein.');
      if (current) {
        await request(`${root}/${current.id}`, {
          method: 'PATCH', body: { titel, beschreibung, etag: current.etag },
        });
        return 'Tagebuch gespeichert.';
      }
      await request(root, { method: 'POST', body: { titel, beschreibung } });
      return 'Tagebuch erstellt.';
    },
  };
}

async function diaryDetail(id: number): Promise<Section> {
  const path = `${root}/${id}`;
  const diary = await request<ReiseTagebuch>(path);
  return {
    title: diary.titel,
    description: diary.beschreibung || undefined,
    rows: diary.beitraege.map((post) => ({
      title: postTitle(post),
      subtitle: join([day(post.datum), post.ort, post.autorName]),
      open: async () => {
        const fresh = await request<ReiseTagebuch>(path);
        const currentPost = fresh.beitraege.find((candidate) => candidate.id === post.id);
        if (!currentPost) throw new Error('Dieser Beitrag ist nicht mehr verfügbar.');
        return postSection(path, fresh, currentPost);
      },
    })),
    empty: 'Noch keine Beiträge',
    actions: diary.rolle === 'besucher' ? undefined : [
      postEditor(path, 'ort'),
      postEditor(path, 'unterwegs'),
      ...(diary.rolle === 'besitzer' ? [diaryEditor(diary)] : []),
    ],
  };
}

export async function reisetagebuch(): Promise<Section> {
  const { tagebuecher } = await request<{ tagebuecher: ReiseTagebuchKarte[] }>(root);
  return {
    rows: tagebuecher.map((diary) => ({
      title: diary.titel,
      subtitle: join([dayRange(diary.von, diary.bis), roles[diary.rolle]]),
      detail: count(diary.beitraege, 'Beitrag', 'Beiträge'),
      open: () => diaryDetail(diary.id),
    })),
    actions: [diaryEditor()],
    empty: 'Keine Reisetagebücher',
  };
}
