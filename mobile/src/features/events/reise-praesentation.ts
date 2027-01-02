import type { ReiseTagebuch } from 'api/lib/reisetagebuch-model';
import type { Action, Row, Section } from '../model';
import { day, dayRange, join } from './labels';
import { postTitle } from './reise-beitrag';

interface Slide {
  title: string;
  description?: string;
  rows: Row[];
}

export function diaryPresentation(path: string, diary: ReiseTagebuch): Section {
  const slides: Slide[] = [{
    title: diary.titel,
    description: join([
      dayRange(diary.beitraege[0]?.datum ?? null, diary.beitraege.at(-1)?.datum ?? null),
      diary.beschreibung,
    ]),
    rows: [],
  }];
  let previousDate = '';
  for (const post of diary.beitraege) {
    if (post.datum !== previousDate) {
      slides.push({ title: day(post.datum), rows: [] });
      previousDate = post.datum;
    }
    const title = postTitle(post);
    const description = join([post.ort, post.autorName]);
    if (post.text || !post.fotos.length) {
      slides.push({
        title, description,
        rows: post.text ? [{ title: 'Beitrag', detail: post.text }] : [],
      });
    }
    for (const photo of post.fotos) {
      slides.push({
        title, description,
        rows: [{
          title: photo.video ? 'Video' : 'Foto',
          imagePath: `${path}/fotos/${photo.id}?groesse=gross`,
        }],
      });
    }
  }

  let index = 0;
  function show(): Section {
    const actions: Action[] = [];
    if (index > 0) actions.push({ label: 'Vorherige Folie', run: async () => { index--; return ''; } });
    if (index < slides.length - 1) actions.push({ label: 'Nächste Folie', run: async () => { index++; return ''; } });
    const slide = slides[index];
    return {
      ...slide,
      description: [`Folie ${index + 1} von ${slides.length}`, slide.description].filter(Boolean).join('\n'),
      empty: '',
      actions,
      reload: async () => show(),
    };
  }
  return show();
}
