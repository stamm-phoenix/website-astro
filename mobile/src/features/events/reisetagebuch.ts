import type { ReiseTagebuch, ReiseTagebuchKarte } from 'api/lib/reisetagebuch-model';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { count, day, dayRange, join } from './labels';
import { postEditor, postSection, postTitle } from './reise-beitrag';
import { diaryPeople, roles } from './reise-personen';
import { diaryPresentation } from './reise-praesentation';

const root = '/api/intern/reisetagebuch';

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
  const own = diary.personen.find(({ login }) => login === diary.login);
  const owner = diary.rolle === 'besitzer';
  const actions: Action[] = [
    ...(diary.rolle === 'besucher' ? [] : [postEditor(path, 'ort'), postEditor(path, 'unterwegs')]),
    { label: 'Präsentation', run: async () => diaryPresentation(path, await request<ReiseTagebuch>(path)) },
    { label: 'Personen', run: async () => ({ ...await diaryPeople(path), reload: () => diaryPeople(path) }) },
  ];
  let accessRemoved = false;
  if (owner) actions.push(diaryEditor(diary), {
    label: 'Tagebuch löschen',
    confirm: `„${diary.titel}“ mit allen Beiträgen und Fotos endgültig löschen?`,
    run: async () => {
      await request(path, { method: 'DELETE', etag: diary.etag });
      accessRemoved = true;
      return 'Tagebuch gelöscht.';
    },
  });
  if (own && (!owner || diary.personen.some((person) => person.id !== own.id && person.rolle === 'besitzer'))) {
    actions.push({
      label: 'Tagebuch verlassen',
      confirm: `„${diary.titel}“ verlassen? Du verlierst den Zugang zu den Beiträgen.`,
      run: async () => {
        await request(`${path}/personen/${own.id}`, { method: 'DELETE' });
        accessRemoved = true;
        return 'Tagebuch verlassen.';
      },
    });
  }

  return {
    title: diary.titel,
    description: diary.beschreibung || undefined,
    reload: () => accessRemoved ? reisetagebuch() : diaryDetail(id),
    rows: diary.beitraege.map((post) => ({
      title: postTitle(post),
      subtitle: join([day(post.datum), post.ort, post.autorName]),
      open: async () => {
        const fresh = await request<ReiseTagebuch>(path);
        const currentPost = fresh.beitraege.find((candidate) => candidate.id === post.id);
        return currentPost ? postSection(path, fresh, currentPost) : diaryDetail(id);
      },
    })),
    empty: 'Noch keine Beiträge',
    actions,
  };
}

export async function reisetagebuch(): Promise<Section> {
  const { tagebuecher } = await request<{ tagebuecher: ReiseTagebuchKarte[] }>(root);
  return {
    rows: tagebuecher.map((diary) => ({
      title: diary.titel,
      subtitle: join([dayRange(diary.von, diary.bis), roles[diary.rolle]]),
      detail: count(diary.beitraege, 'Beitrag', 'Beiträge'),
      imagePath: diary.titelFoto ? `${root}/${diary.id}/fotos/${diary.titelFoto}?groesse=klein` : undefined,
      open: () => diaryDetail(diary.id),
    })),
    actions: [diaryEditor()],
    empty: 'Keine Reisetagebücher',
  };
}
