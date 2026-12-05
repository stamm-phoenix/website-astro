import { app } from '@azure/functions';
import { z } from 'zod';
import { getNikolausTeams } from '../lib/nikolaus-config';
import { readDate } from '../lib/nikolaus-day';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { nikolausGate } from '../lib/nikolaus-staff';
import { setTeamName, TEAM_NAME_MAX } from '../lib/nikolaus-team-names';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { readJsonBody } from '../lib/response-utils';
import { staffHandler } from '../lib/handler';
import { parseWith } from '../lib/validation/zod';

const TEAM_INVALID = 'Dieses Team gibt es an diesem Tag nicht. Bitte lade die Seite neu.';

function teamNameSchema(teams: string[]) {
  return z.object({
    team: z
      .string({ error: TEAM_INVALID })
      .refine((team) => teams.includes(team), { error: TEAM_INVALID }),
    name: z
      .string({ error: 'Bitte gib einen Namen ein oder lass das Feld leer.' })
      .max(TEAM_NAME_MAX * 4, { error: `Der Name darf höchstens ${TEAM_NAME_MAX} Zeichen haben.` })
      .refine((name) => name.trim().length <= TEAM_NAME_MAX, {
        error: `Der Name darf höchstens ${TEAM_NAME_MAX} Zeichen haben.`,
      }),
  });
}

/**
 * PUT: names a team of a day (`{ team, name }`; an empty name removes it). Answers with the names
 * of the day. A name changes no plan, so it is allowed on locked days too.
 */
export const NikolausTeamName = staffHandler(
  'nikolaus-teamname',
  async (request) => {
    const config = await getNikolausSettings();
    const date = readDate(request, config);
    if (!date) return NOT_FOUND;
    const teams = getNikolausTeams(date, config).map((team) => team.name);
    const input = parseWith(teamNameSchema(teams), await readJsonBody(request));
    return ok({ names: await setTeamName(date, input.team, input.name) });
  },
  { gate: nikolausGate }
);

app.http('internPflegeNikolausTeamName', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-teamname',
  handler: NikolausTeamName,
});
