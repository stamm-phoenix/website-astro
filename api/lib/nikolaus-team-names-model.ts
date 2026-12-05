/**
 * Names of the Nikolaus teams per day, shared by the API, its validation and the web. No imports,
 * so the browser can use it.
 */

/** Team names per day: date → team letter → name. */
export type TeamNames = Record<string, Record<string, string>>;

/** Longest name; it has to fit next to the letter on a phone. */
export const TEAM_NAME_MAX = 30;
