import { searchStaffModules } from './generated/staffSearch';
import groups from './generated/links.json';

export interface StaffLink {
  title: string;
  description: string;
  url: string;
}

const origin = 'https://www.stamm-phoenix.de';
export const overviewUrl = `${origin}/leitendenbereich`;

export function searchModules(query: string): StaffLink[] {
  return searchStaffModules(query, groups).flatMap(({ modules }) =>
    modules.map(({ title, description, href }) => ({ title, description, url: origin + href }))
  );
}
