import assert from 'node:assert/strict';
import { HttpRequest, InvocationContext } from '@azure/functions';
import type { TestContext } from 'node:test';
import { GetInternNikolausDispoEndpoint } from '../endpoints/intern-nikolaus-dispo';
import { GetInternNikolausFahrtEndpoint } from '../endpoints/intern-nikolaus-fahrt';
import { GetInternNikolausEinteilungEndpoint } from '../endpoints/intern-nikolaus-helfende';
import { NikolausTeamName } from '../endpoints/intern-nikolaus-teamname';
import { setDayLock } from '../lib/nikolaus-day-lock';
import { getTeamNames, setTeamName, withTeamNames } from '../lib/nikolaus-team-names';
import { deleteNikolausData } from '../lib/nikolaus-cleanup';
import { dbTest, recordQueries } from './fixtures/database';

const DATE = '2026-12-05';

const PRINCIPAL = Buffer.from(
  JSON.stringify({
    identityProvider: 'aad',
    userId: 'staff-test',
    userDetails: 'staff@example.test',
    userRoles: ['authenticated', 'team_leitende'],
  })
).toString('base64');

function request(method: 'GET' | 'PUT', path: string, body?: unknown): HttpRequest {
  return new HttpRequest({
    method,
    url: `https://example.test/api/intern/${path}?date=${DATE}`,
    headers: { 'x-ms-client-principal': PRINCIPAL },
    ...(body === undefined ? {} : { body: { string: JSON.stringify(body) } }),
  });
}

function context(t: TestContext): InvocationContext {
  const result = new InvocationContext();
  t.mock.method(result, 'log', () => undefined);
  return result;
}

dbTest('a team gets a name per day, an empty one removes it', async () => {
  assert.deepEqual(await setTeamName(DATE, 'A', '  Rentiere  '), { A: 'Rentiere' });
  await setTeamName(DATE, 'B', 'Engel');
  await setTeamName('2026-12-06', 'A', 'Sterne');
  assert.deepEqual(await setTeamName(DATE, 'B', ' '), { A: 'Rentiere' });
  assert.deepEqual(await getTeamNames(), {
    [DATE]: { A: 'Rentiere' },
    '2026-12-06': { A: 'Sterne' },
  });
  assert.deepEqual(
    withTeamNames(
      [
        { name: 'A', color: '#1' },
        { name: 'B', color: '#2' },
      ],
      { A: 'Rentiere' }
    ),
    [
      { name: 'A', color: '#1', label: 'Rentiere' },
      { name: 'B', color: '#2' },
    ]
  );
});

dbTest('the Dispo shows the names; naming works on a locked day, only for its teams', async (t) => {
  await setDayLock(DATE, true, 'Nico');
  const named = await NikolausTeamName(
    request('PUT', 'pflege/nikolaus-teamname', { team: 'A', name: 'Rentiere' }),
    context(t)
  );
  assert.equal(named.status, 200);
  assert.deepEqual((named.jsonBody as { names: unknown }).names, { A: 'Rentiere' });

  // Two teams on the test day: there is no team D
  const unknown = await NikolausTeamName(
    request('PUT', 'pflege/nikolaus-teamname', { team: 'D', name: 'X' }),
    context(t)
  );
  assert.equal(unknown.status, 400);
  const tooLong = await NikolausTeamName(
    request('PUT', 'pflege/nikolaus-teamname', { team: 'B', name: 'x'.repeat(31) }),
    context(t)
  );
  assert.equal(tooLong.status, 400);

  const dispo = await GetInternNikolausDispoEndpoint(request('GET', 'nikolaus/dispo'));
  const teams = (dispo.jsonBody as { teams: { name: string; label?: string }[] }).teams;
  assert.deepEqual(
    teams.map((team) => [team.name, team.label]),
    [
      ['A', 'Rentiere'],
      ['B', undefined],
    ]
  );

  // The route and the Einteilung show them too
  const fahrt = await GetInternNikolausFahrtEndpoint(request('GET', 'nikolaus/fahrt'));
  assert.deepEqual(
    (fahrt.jsonBody as { teams: { name: string; label?: string }[] }).teams.map((team) => [
      team.name,
      team.label,
    ]),
    [
      ['A', 'Rentiere'],
      ['B', undefined],
    ]
  );
  const einteilung = await GetInternNikolausEinteilungEndpoint(
    request('GET', 'nikolaus/einteilung')
  );
  assert.deepEqual((einteilung.jsonBody as { teamNames: unknown }).teamNames, {
    [DATE]: { A: 'Rentiere' },
  });
});

dbTest('deleting the bookings removes stored team names', async () => {
  await setTeamName(DATE, 'A', 'Rentiere');
  const result = await deleteNikolausData('bookings', 'staff@example.test');
  assert.equal(result.deleted.teamNames, 1);
  assert.deepEqual(await getTeamNames(), {});
});

dbTest('a write loads the settings once for the gate and the handler', async (t) => {
  const queries = recordQueries(t);

  const named = await NikolausTeamName(
    request('PUT', 'pflege/nikolaus-teamname', { team: 'A', name: 'Rentiere' }),
    context(t)
  );

  assert.equal(named.status, 200);
  assert.equal(queries.filter((q) => q.sql.includes('"nikolaus"."settings"')).length, 1);
});
