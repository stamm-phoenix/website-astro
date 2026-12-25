import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEV_APP_NAME,
  DEV_CONTAINER,
  DEV_DATABASE,
  validDevDeployment,
} from '../lib/dev-deployment';

test('dev deployment requires the isolated app, database, and storage container', () => {
  assert.equal(
    validDevDeployment({
      appName: DEV_APP_NAME,
      appEnvironment: 'dev',
      database: DEV_DATABASE,
      container: DEV_CONTAINER,
    }),
    true
  );
  for (const invalid of [
    {
      appName: 'stamm-phoenix-web',
      appEnvironment: 'dev',
      database: DEV_DATABASE,
      container: DEV_CONTAINER,
    },
    {
      appName: DEV_APP_NAME,
      appEnvironment: 'production',
      database: DEV_DATABASE,
      container: DEV_CONTAINER,
    },
    { appName: DEV_APP_NAME, appEnvironment: 'dev', database: 'website', container: DEV_CONTAINER },
    { appName: DEV_APP_NAME, appEnvironment: 'dev', database: DEV_DATABASE, container: 'blog' },
    {
      appName: DEV_APP_NAME,
      appEnvironment: 'dev',
      database: DEV_DATABASE,
      container: DEV_CONTAINER,
      playwrightApi: 'https://production.test',
    },
  ]) {
    assert.equal(validDevDeployment(invalid), false);
  }
});
