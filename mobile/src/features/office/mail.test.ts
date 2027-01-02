import { afterEach, expect, test } from 'bun:test';
import type { KonversationZeile, PostfachAnsicht } from 'api/lib/postfach-model';
import { bindSession } from '../../connection/api';
import { filterMail, mail } from './mail';

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  bindSession(null, null);
});

function conversation(changes: Partial<KonversationZeile> = {}): KonversationZeile {
  return {
    id: 'opaque+id/123', postfach: 'team', betreff: 'Termin', am: '2027-01-01T10:00:00Z',
    von: { name: 'Alex', adresse: '' }, vorschau: '', anzahl: 1, hatAnhang: false,
    wichtig: false, status: 'neu', zustaendig: null, ...changes,
  };
}

const mailbox = { id: 'team', name: 'Team', address: '', outlookUrl: '' };

test('Postfach kombiniert Stand und Zuständigkeit', () => {
  const assigned = conversation({ status: 'erledigt', zustaendig: { login: 'LEA', name: 'Lea' } });
  const unassigned = conversation();
  const data: PostfachAnsicht = { postfach: mailbox, ich: 'lea', begrenzt: false, konversationen: [assigned, unassigned] };
  expect(filterMail(data, 'erledigt', 'mir')).toEqual([assigned]);
  expect(filterMail(data, 'neu', 'mir')).toEqual([]);
  expect(filterMail(data, 'neu', 'niemand')).toEqual([unassigned]);
});

test('Postfach übergibt die vorherige Zuständigkeit aus der geöffneten Unterhaltung', async () => {
  bindSession('test', null);
  const old = conversation({ zustaendig: { login: 'alex', name: 'Alex' } });
  const writes: unknown[] = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/personen')) return Response.json({ personen: [{ login: 'lea', name: 'Lea' }] });
    if (url.pathname.endsWith('/zustaendig')) {
      writes.push(JSON.parse(String(options?.body)));
      return Response.json({ benachrichtigt: false });
    }
    if (url.pathname.endsWith('/konversation')) return Response.json({
      konversation: old, vollstaendig: true, nachrichten: [], outlookUrl: null,
    });
    return Response.json({ ich: 'lea', postfaecher: [{ ...mailbox, gesperrt: false }], fuerMich: [old] });
  };
  const home = await mail();
  const pending = await home.rows[0].open?.();
  const detail = await pending?.rows[0].open?.();
  const assignment = await detail?.actions?.find((action) => action.label === 'Zuständigkeit ändern')?.run({});
  if (!assignment || typeof assignment === 'string') throw new Error('Zuständigkeitswahl fehlt.');
  expect(assignment.description).toBe('Alex');
  await assignment.rows[0].actions?.[0].run({});
  expect(writes).toEqual([{ konversation: old.id, login: 'lea', vorher: 'Alex' }]);
});
