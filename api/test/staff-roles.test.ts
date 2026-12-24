import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../lib/config';
import type { ReadMemberGroups } from '../lib/staff-roles';
import { getTeamRoles, readMemberGroups } from '../lib/staff-roles';
import * as token from '../lib/token';
import { overrideConfig } from './fixtures/config';

const LEITENDE = CONFIG.staff.teams.leitende.groupId;
const KASSE = CONFIG.staff.teams.kasse.groupId;
const OID = 'http://schemas.microsoft.com/identity/claims/objectidentifier';
const TID = 'http://schemas.microsoft.com/identity/claims/tenantid';

function user(login: string, claims: { typ: string; val: string }[] = []) {
  return { identityProvider: 'aad', userDetails: login, claims };
}

function reader(groups: string[], calls: string[] = []): ReadMemberGroups {
  return async (id, groupIds) => {
    calls.push(id);
    return groupIds.filter((groupId) => groups.includes(groupId));
  };
}

test('maps the teams of the user to roles, asked by the object ID', async () => {
  const calls: string[] = [];
  const roles = await getTeamRoles(
    user('anna@stamm-phoenix.de', [{ typ: OID, val: 'object-1' }]),
    reader([LEITENDE, KASSE], calls)
  );
  assert.deepEqual(roles, ['team_leitende', 'team_kasse']);
  assert.deepEqual(calls, ['object-1']);
});

test('asks by the login without an object ID and gives no role outside the teams', async () => {
  const calls: string[] = [];
  assert.deepEqual(await getTeamRoles(user('gast@stamm-phoenix.de'), reader([], calls)), []);
  assert.deepEqual(calls, ['gast@stamm-phoenix.de']);
  assert.deepEqual(await getTeamRoles(user('bea@stamm-phoenix.de'), reader([LEITENDE])), [
    'team_leitende',
  ]);
});

test('gives other tenants and providers no role', async () => {
  const all = reader([LEITENDE, KASSE]);
  assert.deepEqual(
    await getTeamRoles(user('x@example.test', [{ typ: TID, val: 'other-tenant' }]), all),
    []
  );
  assert.deepEqual(
    await getTeamRoles({ identityProvider: 'github', userDetails: 'x', claims: [] }, all),
    []
  );
});

test('gives preview test accounts every role on previews only, without asking Graph', async (t) => {
  overrideConfig(t, CONFIG.staff, { previewOnlyLogins: ['claude-preview@stamm-phoenix.de'] });
  const calls: string[] = [];
  const preview = user('Claude-Preview@stamm-phoenix.de');
  assert.deepEqual(await getTeamRoles(preview, reader([LEITENDE], calls)), []);
  overrideConfig(t, CONFIG.database, { server: CONFIG.database.previewServer });
  assert.deepEqual(await getTeamRoles(preview, reader([], calls)), [
    'team_leitende',
    'team_kasse',
    'team_vorstand',
    'team_admin',
    'team_verein',
  ]);
  assert.deepEqual(calls, []);
});

test('a blocked account gets no team, and an answer without its state is an error', async (t) => {
  let account: unknown = { accountEnabled: true };
  const request = (path: string): object => {
    const self = {
      select: () => self,
      option: () => self,
      get: async () => account,
      post: async (body: { groupIds: string[] }) => {
        assert.equal(path, '/users/object-1/checkMemberGroups');
        return { value: body.groupIds };
      },
    };
    return self;
  };
  t.mock.method(token, 'getClient', () => ({ api: request }));
  assert.deepEqual(await readMemberGroups('object-1', [LEITENDE]), [LEITENDE]);
  account = { accountEnabled: false };
  assert.deepEqual(await readMemberGroups('object-1', [LEITENDE]), []);
  account = {};
  await assert.rejects(readMemberGroups('object-1', [LEITENDE]));
});
