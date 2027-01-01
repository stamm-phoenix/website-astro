import { searchStaffModules } from './generated/staffSearch';
import groups from './generated/links.json';

export interface StaffLink {
  title: string;
  description: string;
  url: string;
}

export const overviewPath = '/leitendenbereich';

// Only public shortcut metadata travels through the OS. The signed-in workspace
// gets its own permissions, seasonal availability and navigation from the server.
const shortcuts = new Set(groups.flatMap((group) => group.modules.map(({ href }) => href)));

export function workspaceURL(path = overviewPath): string {
  if (path !== overviewPath && !shortcuts.has(path)) throw new Error('Unbekannter Bereich');
  return `phoenix-leitende://app${path}`;
}

export function searchModules(query: string): StaffLink[] {
  return searchStaffModules(query, groups).flatMap(({ modules }) =>
    modules.map(({ title, description, href }) => ({ title, description, url: href }))
  );
}
