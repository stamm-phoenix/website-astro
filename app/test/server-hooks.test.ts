import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

test('the server warms up, keeps protected files private and still exits', () => {
  const env: Record<string, string | undefined> = {
    ...process.env,
    SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
    CONTAINER_APP_NAME: 'stamm-phoenix-web',
    APP_ENVIRONMENT: 'production',
  };
  // Without access to Azure, CampFlow or monitoring: every step fails, nothing is sent
  for (const name of [
    'AZURE_CLIENT_CERT',
    'IDENTITY_ENDPOINT',
    'IDENTITY_HEADER',
    'CAMPFLOW_API_TOKEN',
    'PLAYWRIGHT_API_KEY',
    'MONITOR_CONNECTION_STRING',
    'MOCK_API',
    'PREVIEW_DATABASE',
    'PREVIEW_CONTAINER',
  ])
    delete env[name];
  const run = Bun.spawnSync(
    [process.execPath, fileURLToPath(new URL('fixtures/hooks-run.ts', import.meta.url))],
    { env, timeout: 20_000 }
  );
  const errors = run.stderr.toString();
  expect(run.exitCode, errors).toBe(0);
  const { longestWait, ...answers } = JSON.parse(
    run.stdout.toString().trim().split('\n').at(-1) ?? ''
  );
  // The server keeps answering while the API loads
  expect(longestWait).toBeLessThan(1000);
  expect(answers).toEqual({
    page: [200, 'no-store'],
    belege: [200, 'no-store'],
    // Read in this process with the login of the page
    rolle: { login: 'lea@stamm-phoenix.de' },
    // Two people at once: each page has only the own login and role, and asks a slow source once
    zugleich: [
      [true, false, false],
      [false, true, true],
    ],
    summen: ['kim@stamm-phoenix.de'],
    foto: [200, 'private, max-age=86400, immutable'],
    ohneLogin: [401, 'no-store'],
    fehler: [404, 'no-store'],
    oeffentlich: [200, 'no-store'],
  });
  expect(errors).toContain('"event":"warm-up-failed","step":"token"');
  expect(errors).toContain('"event":"warm-up-failed","step":"database"');
  expect(errors).not.toContain('"step":"api"');
}, 30_000);
