import { expect, test } from 'bun:test';
import { PREVIEW_CLIENT_ID, PREVIEW_DOMAIN } from '../../api/lib/preview-config';

function launch(overrides: Record<string, string> = {}) {
  return Bun.spawnSync(
    [
      process.execPath,
      '-e',
      `
    import { CONFIG } from '../api/lib/config';
    import { matchesDeployment } from './src/lib/server/env';
    import { APP_CONFIG } from './src/lib/server/config';
    console.log(JSON.stringify([
      CONFIG.azure.clientId, CONFIG.database.name, CONFIG.storage.container,
      APP_CONFIG.session.maxAgeSeconds,
      matchesDeployment('stamm-phoenix-pr-722.${PREVIEW_DOMAIN}'),
      matchesDeployment('stamm-phoenix-pr-723.${PREVIEW_DOMAIN}'),
      matchesDeployment('www.stamm-phoenix.de')
    ]));
  `,
    ],
    {
      env: {
        ...process.env,
        CONTAINER_APP_NAME: 'stamm-phoenix-pr-722',
        APP_ENVIRONMENT: 'preview',
        PREVIEW_DATABASE: 'website-pr-722',
        PREVIEW_CONTAINER: 'pr-722',
        ...overrides,
      },
    }
  );
}

test('a PR uses the preview registration and accepts only its own host', () => {
  const run = launch();
  expect(run.exitCode).toBe(0);
  expect(JSON.parse(run.stdout.toString())).toEqual([
    PREVIEW_CLIENT_ID,
    'website-pr-722',
    'pr-722',
    3600,
    true,
    false,
    false,
  ]);
});

test('preview configuration cannot fall back to production or another PR', () => {
  const invalid: Record<string, string>[] = [
    { CONTAINER_APP_NAME: 'stamm-phoenix-web' },
    { PREVIEW_DATABASE: 'website-pr-723' },
    { PREVIEW_CONTAINER: 'pr-723' },
    { APP_ENVIRONMENT: 'production' },
    { PREVIEW_DATABASE: '', PREVIEW_CONTAINER: '', APP_ENVIRONMENT: '' },
  ];
  for (const overrides of invalid) {
    const run = launch(overrides);
    expect(run.exitCode).not.toBe(0);
    expect(run.stderr.toString()).toContain('Invalid preview deployment');
  }
});
