import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/lib/apiError';
import { applyTeamCount } from '../src/lib/nikolausTeamzahl';
import type { TeamCountIo } from '../src/lib/nikolausTeamzahl';
import type { StaffNikolausSteuerung } from '../src/lib/types/nikolaus';

const LABEL = { teams: '1 Team', day: '5.12' };
const CONFLICT = 'Sa., 5.12., 17:00 Uhr: 2 Anmeldungen, aber nur 1 Team(s).';

function steuerung(dates: string[]): StaffNikolausSteuerung {
  return {
    etag: 'v1',
    settings: { days: dates.map((date) => ({ date, start: '17:00', end: '21:00', teams: 2 })) },
  } as unknown as StaffNikolausSteuerung;
}

function conflict(code: string, conflicts: string[]): ApiError {
  return new ApiError(409, 'Passt nicht', { code, fields: { conflicts: conflicts.join('\n') } });
}

/** Answers the saves in turn; records the bodies sent and whether the user was asked. */
function io(answers: (ApiError | null)[], confirmed = true) {
  const sent: Record<string, unknown>[] = [];
  const asked: string[][] = [];
  const result: TeamCountIo = {
    load: async () => steuerung(['2026-12-05', '2026-12-06']),
    save: async (body) => {
      sent.push(body);
      const answer = answers.shift();
      if (answer) throw answer;
      return {};
    },
    confirm: async (options) => {
      asked.push(options.items ?? []);
      return confirmed;
    },
  };
  return { io: result, sent, asked };
}

test('a team count without conflicts is saved without asking', async () => {
  const { io: deps, sent, asked } = io([null]);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-05', 1, LABEL), { status: 'saved' });
  assert.equal(asked.length, 0);
  assert.equal(sent.length, 1);
  assert.equal('acceptConflicts' in sent[0], false);
  const days = (sent[0].settings as { days: { date: string; teams: number }[] }).days;
  assert.deepEqual(
    days.map((day) => day.teams),
    [1, 2]
  );
});

test('conflicts are shown and accepted exactly as shown', async () => {
  const { io: deps, sent, asked } = io([conflict('SETTINGS_CONFLICT', [CONFLICT]), null]);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-05', 1, LABEL), { status: 'saved' });
  assert.deepEqual(asked, [[CONFLICT]]);
  assert.deepEqual(sent[1].acceptConflicts, [CONFLICT]);
});

test('declining keeps the old number', async () => {
  const { io: deps, sent } = io([conflict('SETTINGS_CONFLICT', [CONFLICT])], false);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-05', 1, LABEL), { status: 'declined' });
  assert.equal(sent.length, 1);
});

test('new conflicts while asking are reported, not accepted', async () => {
  const other = 'So., 6.12.: Dispo oder Einteilung nutzen Team C, das es nicht mehr gäbe.';
  const { io: deps } = io([
    conflict('SETTINGS_CONFLICT', [CONFLICT]),
    conflict('SETTINGS_CONFLICT', [CONFLICT, other]),
  ]);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-05', 1, LABEL), {
    status: 'changed',
    conflicts: [CONFLICT, other],
  });
});

test('a blocked team count is not offered to accept', async () => {
  const blocked = 'Sa., 5.12.: Team B hat schon Besuche abgehakt und muss bleiben.';
  const { io: deps, asked } = io([conflict('SETTINGS_BLOCKED', [blocked])]);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-05', 1, LABEL), {
    status: 'blocked',
    conflicts: [blocked],
  });
  assert.equal(asked.length, 0);
});

test('a day removed meanwhile is reported', async () => {
  const { io: deps, sent } = io([]);
  assert.deepEqual(await applyTeamCount(deps, '2026-12-07', 1, LABEL), { status: 'missing' });
  assert.equal(sent.length, 0);
});

test('other errors are passed on', async () => {
  const { io: deps } = io([new ApiError(500, 'Kaputt')]);
  await assert.rejects(applyTeamCount(deps, '2026-12-05', 1, LABEL), /Kaputt/);
});
