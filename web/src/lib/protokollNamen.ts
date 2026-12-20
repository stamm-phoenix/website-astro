/** A person to name in the minutes: the login of their account and the name to show. */
export interface BenanntePerson {
  login: string;
  name: string;
}

/**
 * The name to show for a login. Without a matching person the part before the „@“ is made
 * readable („paula.protokoll@…“ becomes „Paula Protokoll“), so an address never stands in the text.
 */
export function anzeigeName(login: string, personen: readonly BenanntePerson[] = []): string {
  const key = login.trim().toLowerCase();
  if (!key) return '';
  if (!key.includes('@')) return login.trim();
  const person = personen.find((p) => p.login.toLowerCase() === key);
  if (person?.name) return person.name;
  return key
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}
