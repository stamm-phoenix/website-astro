import { searchStaffModules } from './generated/staffSearch';
import type { StaffModuleGroup } from './generated/staffSearch';
import groups from './generated/links.json';

export interface StaffLink {
  title: string;
  description: string;
  url: string;
}

const descriptions: Record<string, string> = {
  '/leitendenbereich/belege': 'Belege prüfen und ergänzen',
  '/leitendenbereich/eigenbeleg': 'Eigenbeleg vorbereiten',
  '/leitendenbereich/qr-code': 'QR-Code für einen Link erstellen',
  '/leitendenbereich/downloads': 'Veröffentlichte Dateien ansehen',
  '/leitendenbereich/fotos': 'Ordner und Fotos ansehen',
};

export function visibleGroups(roles: readonly string[]): StaffModuleGroup[] {
  if (!roles.includes('team_leitende')) return [];
  return groups.map((group) => ({
    ...group,
    modules: group.modules.filter(({ roles: required, seasonal }) =>
      (!seasonal || roles.includes('nikolaus-active')) &&
      (!required.length || required.some((role) => roles.includes(role)))
    ),
  }));
}

export function searchModules(query: string, roles: readonly string[]): StaffLink[] {
  return searchStaffModules(query, visibleGroups(roles)).flatMap(({ modules }) =>
    modules.map(({ title, description, href }) => ({ title, description: descriptions[href] ?? description, url: href }))
  );
}
