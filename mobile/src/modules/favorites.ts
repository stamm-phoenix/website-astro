import { searchModules, visibleGroups, type StaffLink } from './catalog';
import catalog from './generated/favorites.json';
import { yourStaffModules } from './generated/staffSearch';

export interface Shortcut extends StaffLink {
  label: string;
}

const labels = new Map(catalog.labels.map(([path, label]) => [path, label] as const));

/** Keep the same canonical order and mailbox migration as the website, even for hidden roles. */
export function normalizeFavorites(paths: readonly string[]): string[] {
  const selected = new Set(paths.map((path) => catalog.legacyMailboxes.includes(path) ? catalog.mailbox : path));
  return catalog.paths.filter((path) => selected.has(path));
}

export function favoriteChoices(roles: readonly string[]): StaffLink[] {
  const available = searchModules('', roles);
  return catalog.paths.flatMap((path) => available.filter(({ url }) => url === path));
}

export function quickLinks(paths: readonly string[], roles: readonly string[]): Shortcut[] {
  const available = visibleGroups(roles).flatMap(({ modules }) => modules);
  return yourStaffModules(normalizeFavorites(paths), catalog.defaults, available, 3)
    .map(({ href, title, description }) => ({ url: href, title, description, label: labels.get(href) ?? title }));
}
