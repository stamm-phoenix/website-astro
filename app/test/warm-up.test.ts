import { afterEach, expect, spyOn, test } from 'bun:test';
import { isDeployedServer, runSteps } from '../src/lib/server/warmUp';

const NAMES = ['CONTAINER_APP_NAME', 'CONTAINER_APP_JOB_NAME', 'MOCK_API'] as const;
const before = NAMES.map((name) => process.env[name]);
afterEach(() => {
  NAMES.forEach((name, index) => {
    if (before[index] === undefined) delete process.env[name];
    else process.env[name] = before[index];
  });
});

test('only the web app on Azure warms up', () => {
  for (const name of NAMES) delete process.env[name];
  expect(isDeployedServer()).toBe(false);
  process.env.CONTAINER_APP_NAME = 'stamm-phoenix-web';
  expect(isDeployedServer()).toBe(true);
  process.env.CONTAINER_APP_JOB_NAME = 'web-newsletter';
  expect(isDeployedServer()).toBe(false);
  delete process.env.CONTAINER_APP_JOB_NAME;
  process.env.MOCK_API = '1';
  expect(isDeployedServer()).toBe(false);
});

test('a failed step says so in one line without details, and the next one still runs', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const done: string[] = [];
    let answered = false;
    await runSteps([
      {
        name: 'database',
        run: () => {
          setTimeout(() => (answered = true));
          throw new TypeError('Login failed for lea@example.org');
        },
      },
      // Between two steps the server answers what is waiting, e.g. /healthz
      { name: 'api', run: () => done.push(`api ${answered}`) },
    ]);
    expect(done).toEqual(['api true']);
    expect(log.mock.calls).toEqual([
      ['{"level":"error","event":"warm-up-failed","step":"database","error":"TypeError"}'],
    ]);
  } finally {
    log.mockRestore();
  }
});
