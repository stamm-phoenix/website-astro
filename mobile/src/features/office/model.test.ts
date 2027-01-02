import { afterEach, expect, test } from 'bun:test';
import type { AbstimmungDetail } from 'api/lib/abstimmung-model';
import { bindSession } from '../../connection/api';
import { office } from './index';
import { asHtml, dateInput, plainHtml } from './text';
import { ballot, editedVote, newVote, voteRows } from './votes';

function vote(changes: Partial<AbstimmungDetail> = {}): AbstimmungDetail {
  return {
    id: 21, titel: 'Wann treffen wir uns?', beschreibung: '', maxAuswahl: 1,
    vielleichtErlaubt: true, sichtbarkeit: 'geheim', einsicht: 'anzahl', geschlossen: false,
    erstelltVonName: 'Alex', erstelltAm: '2027-01-01', eigene: false, etag: '"21-v1"',
    optionen: [
      { id: 3, text: 'Montag', stimmen: 1, vielleicht: 0 },
      { id: 8, text: 'Dienstag', stimmen: 0, vielleicht: 1 },
    ],
    antworten: [{ name: 'Vertraulicher Name', gewaehlt: [3], vielleicht: [8] }],
    zahlenVerborgen: true, anzahlAntworten: 1, ich: null,
    link: 'https://example.test/geheimer-link', teilnahmen: null,
    ...changes,
  };
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  bindSession(null, null);
});

test('Abstimmungsansicht hält gesperrte Zahlen und Einzelantworten zurück', async () => {
  const hidden = voteRows(vote());
  expect(hidden).toEqual([
    { title: 'Montag', subtitle: undefined, detail: undefined },
    { title: 'Dienstag', subtitle: undefined, detail: undefined },
  ]);
  const named = voteRows(vote({ einsicht: 'namen' }));
  const detail = await named.find((row) => row.title === 'Wer abgestimmt hat')?.open?.();
  expect(detail?.rows).toEqual([{ title: 'Vertraulicher Name', detail: undefined }]);
});

test('Stimmabgabe trennt Ja und Vielleicht und prüft das Limit', () => {
  expect(ballot(vote(), { 3: 'yes', 8: 'maybe' })).toEqual({ gewaehlt: [3], vielleicht: [8] });
  expect(ballot(vote(), { 3: 'no', 8: 'no' })).toEqual({ gewaehlt: [], vielleicht: [] });
  expect(() => ballot(vote(), { 3: 'yes', 8: 'yes' })).toThrow('höchstens 1');
  expect(() => ballot(vote({ vielleichtErlaubt: false }), { 8: 'maybe' })).toThrow('nicht möglich');
});

test('Neue Abstimmungen übernehmen Optionen und die ausdrückliche Sichtbarkeit', () => {
  const values = {
    title: ' Termin? ', description: ' ', options: 'Mo\n\nDi\n', max: '',
    visibility: 'anonym', maybe: 'yes',
  };
  expect(newVote(values)).toEqual({
    titel: 'Termin?', beschreibung: '', maxAuswahl: null, sichtbarkeit: 'anonym',
    vielleichtErlaubt: true, optionen: [{ text: 'Mo' }, { text: 'Di' }], bekannteStimmen: {},
  });
  expect(() => newVote({ ...values, options: 'Mo\nmo' })).toThrow('nur einmal');
});

test('Bearbeitete Abstimmungen behalten Options-IDs und melden den gelesenen Stimmenstand', () => {
  const updated = editedVote(vote(), {
    title: 'Neuer Titel', description: '', 'option-3': '', 'option-8': 'Di',
    options: 'Mittwoch', max: '1', visibility: 'geheim', maybe: 'yes',
  });
  expect(updated.optionen).toEqual([{ id: 8, text: 'Di' }, { text: 'Mittwoch' }]);
  expect(updated.bekannteStimmen).toEqual({ 3: 1, 8: 1 });
});

test('Abstimmungsaktionen verwenden die Live-Berechtigung und die aktuelle Version', async () => {
  bindSession('test-session', null);
  const writes: unknown[] = [];
  let eigene = false;
  globalThis.fetch = (async (_input, options) => {
    if (options?.method === 'PATCH') {
      writes.push(JSON.parse(String(options.body)));
      return new Response(null, { status: 204 });
    }
    if (String(_input).endsWith('/21')) return Response.json(vote({ eigene }));
    return Response.json([{ id: 21, titel: 'Wann?', geschlossen: false, antworten: 1 }]);
  }) as typeof fetch;
  const list = await office('test-user').abstimmungen();
  const open = list.rows[0]?.open;
  expect((await open?.())?.actions?.map((action) => action.label)).toEqual(['Abstimmen']);
  eigene = true;
  const section = await open?.();
  await section?.actions?.find((action) => action.label === 'Abstimmung beenden')?.run({});
  expect(writes).toEqual([{ etag: '"21-v1"', geschlossen: true }]);
});

test('Native Textansichten dekodieren Entitäten und behalten Absatzumbrüche', () => {
  expect(plainHtml('<p>Gr&uuml;&szlig;e<br>aus Köln</p><p>&lt;3 &#x1F44D;</p>')).toBe('Grüße\naus Köln\n<3 👍');
  expect(asHtml('<Beispiel> &\nFolgezeile')).toBe('<p>&lt;Beispiel&gt; &amp;<br>Folgezeile</p>');
  expect(() => dateInput('2027-02-29')).toThrow('gültiges Datum');
  expect(dateInput('2028-02-29')).toBe('2028-02-29');
});

test('Protokolle im Review verlangen die ausdrückliche Freigabe durch die eigene Person', async () => {
  bindSession('test-session', null);
  const writes: unknown[] = [];
  globalThis.fetch = (async (input, options) => {
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return Response.json({ aufgaben: 2 });
    }
    if (String(input).endsWith('/5')) {
      return Response.json({
        id: 5, title: 'Leitendenrunde', date: '2027-01-08', status: 'review', createdBy: 'lea@example.test',
        etag: '"p5-v2"', reviewNote: '', sperre: null,
        inhalt: {
          kopf: { sitzungsleitung: [], protokollant: [], teilnehmende: [] },
          naechsteSitzung: {},
          punkte: [],
        },
      });
    }
    return Response.json({
      protokolle: [{ id: 5, title: 'Leitendenrunde', date: '2027-01-08', status: 'review' }],
      today: '2027-01-08', defaultTitle: 'Leitendenrunde',
    });
  }) as typeof fetch;
  const overview = await office('lea', 'LEA@example.test').protokolle();
  const detail = await overview.rows[0]?.open?.();
  const approve = detail?.actions?.find((action) => action.label === 'Freigeben');
  expect(approve?.confirm).toContain('ohne zweite Person');
  expect(await approve?.run({})).toContain('2');
  expect(writes).toEqual([{ action: 'approve', etag: '"p5-v2"', ownConfirmed: true }]);
});

test('Redaktion zeigt bei Versionskonflikt den Inhalt, verhindert aber die Freigabe', async () => {
  bindSession('test', null);
  const item = { kind: 'blog', id: '14', title: 'Rückblick', etag: '"list"' };
  globalThis.fetch = async (input) => Response.json(String(input).endsWith('/14')
    ? { content: '<p>Neue Fassung</p>', etag: '"new"' } : [item]);
  const list = await office('lea').redaktion();
  const detail = await list.rows[0].open?.();
  expect(detail?.description).toContain('Neue Fassung');
  expect(detail?.actions).toEqual([]);
});
