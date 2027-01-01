import type { ReiseVerkehrsmittel } from 'api/lib/reisetagebuch-karte';
import type {
  ReiseBeitrag,
  ReiseBeitragArt,
  ReiseBeitragInput,
  ReiseTagebuch,
} from 'api/lib/reisetagebuch-model';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { count, day, join, timestamp } from './labels';

const travelModes: Record<ReiseVerkehrsmittel, string> = {
  flugzeug: 'Flugzeug',
  zug: 'Zug',
  bus: 'Bus',
  auto: 'Auto',
  schiff: 'Schiff oder Fähre',
  fahrrad: 'Fahrrad',
  zu_fuss: 'Zu Fuß',
  anderes: 'Anderes',
};

export function canEditPost(diary: Pick<ReiseTagebuch, 'rolle' | 'login'>, post: ReiseBeitrag): boolean {
  const login = diary.login.toLowerCase();
  return diary.rolle === 'besitzer' || Boolean(
    diary.rolle === 'autor' && login && post.autoren.some((author) => author.login.toLowerCase() === login),
  );
}

export function postTitle(post: ReiseBeitrag): string {
  return post.titel || post.ort || (post.verkehrsmittel ? travelModes[post.verkehrsmittel] : 'Beitrag');
}

export function postInput(
  art: ReiseBeitragArt,
  values: Record<string, string>,
  post?: ReiseBeitrag,
): ReiseBeitragInput {
  const datum = values.date?.trim() ?? '';
  const parsed = new Date(datum + 'T00:00:00Z');
  if (!/^[12]\d{3}-\d{2}-\d{2}$/.test(datum) ||
      !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== datum) {
    throw new Error('Bitte gib ein gültiges Datum im Format JJJJ-MM-TT ein.');
  }
  const titel = values.title?.trim() ?? '';
  const text = values.text?.trim() ?? '';
  const ort = art === 'ort' ? values.place?.trim() ?? '' : '';
  const fotos = post?.fotos.map(({ id }) => id) ?? [];
  if (titel.length > 200 || ort.length > 200 || text.length > 10_000) {
    throw new Error('Titel und Ort dürfen je 200 Zeichen lang sein, der Text 10.000.');
  }
  const changedPlace = post?.ort !== ort;
  const mode = Object.keys(travelModes).find((key) => key === values.mode) as ReiseVerkehrsmittel | undefined;
  if (art === 'unterwegs' && !mode) throw new Error('Bitte wähle ein Verkehrsmittel aus.');
  if (art === 'ort' && !titel && !text && !fotos.length) {
    throw new Error('Bitte gib einen Titel oder Text ein.');
  }
  return {
    art, datum, titel, text, ort, fotos,
    lat: changedPlace ? null : post?.lat ?? null,
    lon: changedPlace ? null : post?.lon ?? null,
    land: changedPlace ? null : post?.land ?? null,
    kategorie: post?.kategorie ?? null,
    wegpunkte: post?.wegpunkte ?? [],
    verkehrsmittel: art === 'unterwegs' ? mode ?? null : null,
  };
}

export function postEditor(path: string, art: ReiseBeitragArt, post?: ReiseBeitrag): Action {
  const fields: Field[] = [
    { key: 'date', label: 'Datum', initial: post?.datum, placeholder: 'JJJJ-MM-TT', required: true },
    { key: 'title', label: 'Titel', initial: post?.titel },
    { key: 'text', label: 'Text', initial: post?.text, multiline: true },
  ];
  if (art === 'ort') {
    fields.push({ key: 'place', label: 'Ort', initial: post?.ort });
  } else {
    fields.push({
      key: 'mode', label: 'Verkehrsmittel', initial: post?.verkehrsmittel ?? undefined,
      required: true,
      choices: Object.entries(travelModes).map(([value, label]) => ({ value, label })),
    });
  }
  return {
    label: post ? 'Beitrag bearbeiten' : art === 'ort' ? 'Beitrag an einem Ort' : 'Beitrag unterwegs',
    fields,
    run: async (values) => {
      const body = postInput(art, values, post);
      if (post) {
        await request(`${path}/beitraege/${post.id}`, { method: 'PATCH', body: { ...body, etag: post.etag } });
        return 'Beitrag gespeichert.';
      }
      await request(`${path}/beitraege`, { method: 'POST', body });
      return 'Beitrag hinzugefügt.';
    },
  };
}

export function postSection(path: string, diary: ReiseTagebuch, post: ReiseBeitrag): Section {
  const comments = post.kommentare.filter(({ fotoId }) => fotoId === null);
  const reactions = post.reaktionen.filter(({ fotoId }) => fotoId === null);
  const videos = post.fotos.filter(({ video }) => !!video).length;
  const photos = post.fotos.length - videos;
  const rows: Row[] = [
    ...(post.text ? [{ title: 'Beitrag', detail: post.text }] : []),
    ...(photos ? [{ title: count(photos, 'Foto', 'Fotos') }] : []),
    ...(videos ? [{ title: count(videos, 'Video', 'Videos') }] : []),
    ...(reactions.length ? [{
      title: 'Reaktionen',
      detail: reactions.map(({ emoji, anzahl, ich }) => `${emoji} ${anzahl}${ich ? ' (auch von dir)' : ''}`).join(' · '),
    }] : []),
    ...comments.map((comment): Row => ({
      title: comment.name + (comment.gast ? ' (Gast)' : ''),
      subtitle: timestamp(comment.am),
      detail: comment.text,
      actions: comment.darfLoeschen ? [{
        label: 'Kommentar löschen',
        confirm: 'Diesen Kommentar löschen?',
        run: async () => {
          await request(`${path}/kommentare/${comment.id}`, { method: 'DELETE' });
          return 'Kommentar gelöscht.';
        },
      }] : undefined,
    })),
  ];
  return {
    title: postTitle(post),
    description: join([
      day(post.datum), post.ort,
      post.verkehrsmittel ? travelModes[post.verkehrsmittel] : '',
      post.autorName,
    ]),
    rows,
    actions: [
      ...(canEditPost(diary, post) ? [postEditor(path, post.art, post)] : []),
      {
        label: 'Kommentieren',
        fields: [{ key: 'text', label: 'Kommentar', required: true, multiline: true }],
        run: async ({ text }) => {
          const message = text?.trim() ?? '';
          if (!message || message.length > 2000) throw new Error('Bitte gib einen Kommentar mit bis zu 2.000 Zeichen ein.');
          await request(`${path}/kommentare`, {
            method: 'POST', body: { beitragId: post.id, fotoId: null, text: message },
          });
          return 'Kommentar gespeichert.';
        },
      },
      {
        label: 'Reagieren',
        fields: [{
          key: 'emoji', label: 'Reaktion', required: true,
          choices: ['❤️', '👍', '😂', '😮', '😢', '🔥'].map((emoji) => ({
            value: emoji,
            label: reactions.some((reaction) => reaction.emoji === emoji && reaction.ich)
              ? `${emoji} zurücknehmen` : emoji,
          })),
        }],
        run: async ({ emoji }) => {
          await request(`${path}/reaktionen`, {
            method: 'POST', body: { beitragId: post.id, fotoId: null, emoji },
          });
          return 'Reaktion gespeichert.';
        },
      },
    ],
  };
}
