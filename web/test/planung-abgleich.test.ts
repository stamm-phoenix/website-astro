import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlanungAnsicht } from '../../api/lib/essen-planung-model';
import { ApiError } from '../src/lib/apiError';
import { LIVE_SICHERHEIT_MS, type LiveOptionen } from '../src/lib/live';
import { PLANUNG_POLL_MS, startePlanungAbgleich } from '../src/lib/planungAbgleich';
import { FakeClock, settle } from './fixtures/fake-clock';

function start() {
  const clock = new FakeClock();
  const server = {
    stand: '1',
    fehler: null as Error | null,
    anfragen: 0,
    halt: undefined as Promise<void> | undefined,
  };
  const seite = { stand: '1', speichert: false, offline: false, ungueltig: false };
  let live!: LiveOptionen;
  let liveOffen = true;
  const abgleich = startePlanungAbgleich(
    'token',
    {
      stand: () => seite.stand,
      speichert: () => seite.speichert,
      sichtbar: () => true,
      hole: async (seit) => {
        server.anfragen += 1;
        if (server.fehler) throw server.fehler;
        const { stand } = server;
        await server.halt;
        return seit === stand ? { stand } : { stand, ansicht: { stand } as PlanungAnsicht };
      },
      zeige: (ansicht) => (seite.stand = ansicht.stand),
      offline: (ist) => (seite.offline = ist),
      linkUngueltig: () => (seite.ungueltig = true),
    },
    {
      clock,
      live: (optionen) => {
        live = optionen;
        return () => (liveOffen = false);
      },
    }
  );
  return { clock, server, seite, live, abgleich, liveOffen: () => liveOffen };
}

test('without a live connection the page asks every 2.5 seconds', async () => {
  const t = start();
  await t.clock.advance(PLANUNG_POLL_MS * 4);
  assert.equal(t.server.anfragen, 4);
  t.server.stand = '2';
  await t.clock.advance(PLANUNG_POLL_MS);
  assert.equal(t.seite.stand, '2');
  t.abgleich.stoppe();
});

test('a live connection replaces the asking, until it fails', async () => {
  const t = start();
  t.live.verbunden?.(true);
  await t.live.geaendert('1');
  await t.clock.advance(LIVE_SICHERHEIT_MS);
  assert.equal(t.server.anfragen, 1);
  t.server.stand = '2';
  await t.live.geaendert('2');
  assert.equal(t.seite.stand, '2');
  assert.equal(t.server.anfragen, 2);
  t.live.verbunden?.(false);
  await t.clock.advance(PLANUNG_POLL_MS * 2);
  assert.equal(t.server.anfragen, 4);
  t.abgleich.stoppe();
  assert.equal(t.liveOffen(), false);
  assert.deepEqual(t.clock.pending(), []);
});

test('a change reported while saving is loaded afterwards', async () => {
  const t = start();
  t.live.verbunden?.(true);
  t.seite.speichert = true;
  t.server.stand = '3';
  await t.live.geaendert('3');
  assert.equal(t.server.anfragen, 0);
  t.seite.speichert = false;
  t.seite.stand = '2';
  await t.clock.advance(PLANUNG_POLL_MS);
  assert.equal(t.seite.stand, '3');
  t.abgleich.stoppe();
});

test('a failure shows and is repeated with growing pauses; a dead link ends everything', async () => {
  const t = start();
  t.live.verbunden?.(true);
  t.server.fehler = new Error('offline');
  await t.live.geaendert('2');
  assert.equal(t.seite.offline, true);
  await t.clock.advance(5000);
  assert.equal(t.server.anfragen, 2);
  t.server.fehler = new ApiError(404, 'weg', { code: 'LINK_UNGUELTIG' });
  await t.clock.advance(10_000);
  await settle();
  assert.equal(t.seite.ungueltig, true);
  assert.equal(t.liveOffen(), false);
  assert.deepEqual(t.clock.pending(), []);
});

test('a late answer never replaces the newer view of an own change', async () => {
  const t = start();
  t.live.verbunden?.(true);
  let weiter = (): void => undefined;
  t.server.halt = new Promise((resolve) => (weiter = resolve));
  t.server.stand = '2';
  const pruefung = t.live.geaendert('2');
  await settle();
  // Saved and answered while the check is still on its way
  t.server.stand = '3';
  t.seite.stand = '3';
  t.server.halt = undefined;
  weiter();
  await pruefung;
  assert.equal(t.seite.stand, '3');
  t.abgleich.stoppe();
});
