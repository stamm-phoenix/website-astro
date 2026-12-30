import '../../web/test/setup/svelte-runes';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plugin } from 'bun';
import { afterEach, expect, mock, test } from 'bun:test';

/**
 * Who „(ich)“ is across the navigations of SvelteKit: the bridge to the events of Astro
 * (`astroEvents.ts`), the guard of unsaved input and what the layout does in `onNavigate`.
 */
interface Navigation {
  to: { url: URL };
  from: { url: URL };
  willUnload: boolean;
  type: string;
  cancel: () => void;
}
const before: ((navigation: Navigation) => void)[] = [];
const after: ((navigation: Navigation) => void)[] = [];
void mock.module('$app/navigation', () => ({
  beforeNavigate: (run: (navigation: Navigation) => void) => before.push(run),
  afterNavigate: (run: (navigation: Navigation) => void) => after.push(run),
  goto: () => Promise.resolve(),
}));
// `bun test` resolves no virtual modules: the alias of vite.config.ts, in the one file that needs it
plugin({
  name: 'astro-transitions',
  setup(build) {
    build.onLoad({ filter: /\/unsavedChanges\.ts$/ }, ({ path }) => ({
      contents: readFileSync(path, 'utf8').replaceAll(
        'astro:transitions/client',
        fileURLToPath(new URL('../src/lib/astroTransitions.ts', import.meta.url))
      ),
      loader: 'ts',
    }));
  },
});
// The question of the guard stays open: the person has not confirmed leaving
void mock.module('../../web/src/lib/confirm', () => ({
  confirmAction: () => new Promise(() => {}),
}));

const scope = globalThis as unknown as Record<string, unknown>;
scope.document = Object.assign(new EventTarget(), { getElementById: () => null });
scope.window = new EventTarget();
scope.history = { state: null };

const { bridgeAstroEvents } = await import('../src/lib/astroEvents');
const { openingRequests } = await import('../src/lib/earlyStaffRequests');
const { authStore } = await import('../../web/src/lib/authStore.svelte');
const { leaveEarlyAnswers } = await import('../../web/src/lib/earlyRequests');
const { ichStore, ladeIch } = await import('../../web/src/lib/ichStore.svelte');
const { guardUnsavedChanges } = await import('../../web/src/lib/unsavedChanges');
bridgeAstroEvents();
authStore.principal = { userId: 'lea', userDetails: 'lea' } as typeof authStore.principal;

const realFetch = globalThis.fetch;
let asked = 0;
globalThis.fetch = (async () => {
  asked++;
  return Response.json({ login: 'lea', campflow: null });
}) as unknown as typeof fetch;
afterEach(() => {
  asked = 0;
});
process.on('exit', () => (globalThis.fetch = realFetch));

const abrechnung = '/leitendenbereich/abrechnung/evt_Sola26';
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));

/** As `navigate` in SvelteKit: a stopped navigation ends before `onNavigate`. */
function go(path: string): boolean {
  let cancelled = false;
  const navigation: Navigation = {
    to: { url: new URL(path, 'https://example.org') },
    from: { url: new URL(abrechnung, 'https://example.org') },
    willUnload: false,
    type: 'link',
    cancel: () => (cancelled = true),
  };
  for (const run of before) run(navigation);
  if (cancelled) return false;
  leaveEarlyAnswers(openingRequests(navigation.to.url, ['team_leitende']));
  for (const run of after) run(navigation);
  return true;
}

test('a page kept by unsaved input does not ask again who one is', async () => {
  ladeIch();
  await settle();
  expect(asked).toBe(1);
  expect(ichStore.ich?.login).toBe('lea');

  const stopGuard = guardUnsavedChanges(() => true);
  expect(go('/leitendenbereich/mitglieder')).toBe(false);
  // „Teilnehmende“ opens and marks its entries
  ladeIch();
  await settle();
  stopGuard();
  expect(asked).toBe(1);
});

test('a page that really opens asks once', async () => {
  ladeIch();
  await settle();
  asked = 0;
  expect(go('/leitendenbereich/mitglieder')).toBe(true);
  ladeIch();
  ladeIch();
  await settle();
  expect(asked).toBe(1);
});
