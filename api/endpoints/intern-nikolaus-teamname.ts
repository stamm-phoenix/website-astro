import { app } from '@azure/functions';
import { getNikolausTeams } from '../lib/nikolaus-config';
import { readDate } from '../lib/nikolaus-day';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { nikolausGate } from '../lib/nikolaus-staff';
import { setTeamName } from '../lib/nikolaus-team-names';
import { NOT_FOUND, ok } from '../lib/pflege-api';
import { readJsonBody } from '../lib/response-utils';
import { staffHandler } from '../lib/handler';
import { validateTeamName } from '../lib/validation/nikolaus-team-name';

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
    const input = validateTeamName(await readJsonBody(request), teams);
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
