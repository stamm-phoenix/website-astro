import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpRequest, InvocationContext } from '@azure/functions';
import * as aktionArt from '../lib/aktion-art';
import * as campflow from '../lib/campflow';
import * as personen from '../lib/personen';
import { GetInternAktionEndpoint } from '../endpoints/intern-aktion';

const context = new InvocationContext({ functionName: 'aktion-test' });

test('an Aktion names the login its own registrations were matched for', async (t) => {
  const event = { id: 'evt_Lager', title: 'Stammeslager 2026' } as campflow.CampflowEvent;
  t.mock.method(campflow, 'getCampflowEvents', async () => [event]);
  t.mock.method(campflow, 'campflowGetAll', async () => []);
  t.mock.method(aktionArt, 'getAktionArt', async () => ({
    zuschussfaehig: true,
    keineAktion: false,
  }));
  const eigene = t.mock.method(personen, 'eigeneAnmeldungen', async () => ['per_eigene']);
  const principal = {
    identityProvider: 'aad',
    userId: 'test-staff',
    userDetails: 'Staff@Example.test',
    userRoles: ['authenticated', 'team_leitende'],
  };

  const response = await GetInternAktionEndpoint(
    new HttpRequest({
      url: 'https://example.test/api/intern/aktionen/evt_Lager',
      method: 'GET',
      headers: {
        'x-ms-client-principal': Buffer.from(JSON.stringify(principal)).toString('base64'),
      },
      params: { id: 'evt_Lager' },
    }),
    context
  );

  assert.equal(response.status, 200);
  const body = response.jsonBody as { ich: string[]; login: string };
  assert.deepEqual(body.ich, ['per_eigene']);
  // Lower case, like `/api/intern/ich`, so the page can compare both
  assert.equal(body.login, 'staff@example.test');
  assert.equal(eigene.mock.calls[0].arguments[0], 'Staff@Example.test');
});
