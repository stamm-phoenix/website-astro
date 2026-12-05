/**
 * Validation of the name of a Nikolaus team for a day. Errors are `ValidationError`s with the
 * messages of the form, at `team` and `name`.
 */
import { z } from 'zod';
import { lenientObject, parseWith } from './zod';
import { TEAM_NAME_MAX } from '../nikolaus-team-names-model';

const TEAM_INVALID = 'Dieses Team gibt es an diesem Tag nicht. Bitte lade die Seite neu.';
const NAME_TOO_LONG = `Der Name darf höchstens ${TEAM_NAME_MAX} Zeichen haben.`;

export interface TeamNameInput {
  team: string;
  /** Trimmed; empty removes the name. */
  name: string;
}

function teamNameSchema(teams: readonly string[]) {
  return lenientObject({
    team: z
      .string({ error: TEAM_INVALID })
      .refine((team) => teams.includes(team), { error: TEAM_INVALID }),
    name: z
      .string({ error: 'Bitte gib einen Namen ein oder lass das Feld leer.' })
      .transform((name) => name.trim())
      .refine((name) => name.length <= TEAM_NAME_MAX, { error: NAME_TOO_LONG }),
  });
}

/**
 * Checks the name of a team.
 * @param teams The team letters of the day.
 */
export function validateTeamName(body: unknown, teams: string[]): TeamNameInput {
  return parseWith(teamNameSchema(teams), body);
}
