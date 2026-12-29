import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';
import { INITIAL_ANSWERS_ID, provideInitialAnswers } from '../../web/src/lib/initialAnswers';
import type { InitialAnswers } from '../../web/src/lib/initialAnswers';
import type { PageAddress } from '../../web/src/lib/staffPageRequests';
import { earlyStaffRequests } from '../src/lib/earlyStaffRequests';

const template = readFileSync(new URL('../src/app.html', import.meta.url), 'utf8');
const tasks = '/api/intern/pflege/aufgaben';
const address: PageAddress = {
  pathname: '/leitendenbereich/aufgaben',
  search: '',
  searchParams: { get: () => null, has: () => false },
};

function earlyGets(answers: InitialAnswers): string[] {
  provideInitialAnswers(() => answers);
  const requests = earlyStaffRequests(address);
  provideInitialAnswers(() => undefined);
  const page = template
    .replace(
      '%sveltekit.head%',
      `<meta name="phoenix-early-requests" content='${JSON.stringify(requests)}'>`
    )
    .replace(
      '%sveltekit.body%',
      `<script type="application/json" id="${INITIAL_ANSWERS_ID}">${JSON.stringify(answers)}</script>`
    );

  const { document } = parseHTML(page);
  const bootstrap = [...document.head.querySelectorAll('script')].find((script) =>
    script.textContent?.includes('window.phoenixEarly')
  );
  expect(bootstrap).toBeDefined();
  const gets: string[] = [];
  runInNewContext(bootstrap!.textContent!, {
    document,
    window: {},
    location: { hash: '' },
    AbortController,
    fetch: (url: string) => {
      gets.push(url);
      return Promise.resolve(new Response());
    },
  });
  return gets;
}

test('the document starts the early fallback only when the Aufgaben answer is missing', () => {
  expect(earlyGets({})).toContain(tasks);
  expect(earlyGets({ [tasks]: { data: [], outdated: false } })).not.toContain(tasks);
  // A stale embedded answer is displayed before the store requests the fresh version.
  expect(earlyGets({ [tasks]: { data: [], outdated: true } })).not.toContain(tasks);
});
