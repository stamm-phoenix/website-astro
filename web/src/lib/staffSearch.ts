import { normalize } from './listenFilter';
import type { StaffModule } from './staffModuleTypes';

/** A group of modules as the menu and the start page show it. */
export interface StaffModuleGroup {
  id: string;
  title: string;
  modules: StaffModule[];
}

interface SearchWord {
  text: string;
  useUmlautSpelling: boolean;
}

interface SearchText {
  plain: string;
  umlautSpelling?: string;
}

function searchText(text: string, useUmlautSpelling: boolean): SearchText {
  const plain = normalize(text);
  if (!useUmlautSpelling) return { plain };

  // Expand actual umlauts in the catalog so literal digraphs like the ue in Steuerung survive.
  const composed = text.normalize('NFC');
  const expanded = composed.replace(/ä/gi, 'ae').replace(/ö/gi, 'oe').replace(/ü/gi, 'ue');
  return expanded === composed ? { plain } : { plain, umlautSpelling: normalize(expanded) };
}

function matches(text: SearchText, word: SearchWord, method: 'startsWith' | 'includes'): boolean {
  return (
    text.plain[method](word.text) ||
    (word.useUmlautSpelling && (text.umlautSpelling?.[method](word.text) ?? false))
  );
}

/** Scores a module for every word of the query; 0 if a word matches nothing. */
function score(
  module: StaffModule,
  group: StaffModuleGroup,
  words: SearchWord[],
  useUmlautSpelling: boolean
): number {
  const title = searchText(module.title, useUmlautSpelling);
  const keywords = (module.keywords ?? []).map((keyword) => searchText(keyword, useUmlautSpelling));
  const rest = searchText(`${module.description} ${group.title}`, useUmlautSpelling);
  let total = 0;
  for (const word of words) {
    if (matches(title, word, 'startsWith')) total += 8;
    else if (matches(title, word, 'includes')) total += 5;
    else if (keywords.some((keyword) => matches(keyword, word, 'startsWith'))) total += 4;
    else if (keywords.some((keyword) => matches(keyword, word, 'includes'))) total += 2;
    else if (matches(rest, word, 'includes')) total += 1;
    else return 0;
  }
  return total;
}

/**
 * The groups with the modules matching `query` in title, keywords, description or group name,
 * the best match first: within each group and across the groups, so the first module shown is
 * the one Enter opens. Every group as it is for an empty query. A module shown in two groups
 * appears only in the first.
 */
export function searchStaffModules(query: string, groups: StaffModuleGroup[]): StaffModuleGroup[] {
  const words = normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, useUmlautSpelling: /ae|oe|ue/.test(text) }));
  if (words.length === 0) return groups;
  const useUmlautSpelling = words.some((word) => word.useUmlautSpelling);
  const seen = new Set<string>();
  return groups
    .map((group) => {
      const scored = group.modules
        .filter((module) => !seen.has(module.href))
        .map((module) => ({ module, score: score(module, group, words, useUmlautSpelling) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      for (const entry of scored) seen.add(entry.module.href);
      return {
        group: { ...group, modules: scored.map((entry) => entry.module) },
        best: scored[0]?.score ?? 0,
      };
    })
    .filter((entry) => entry.best > 0)
    .sort((a, b) => b.best - a.best)
    .map((entry) => entry.group);
}

/**
 * The areas of a person: the favorites in their order, then the recently used ones that are not
 * favorites, at most `limit`. Paths without a known module are skipped.
 */
export function yourStaffModules(
  favorites: string[],
  recent: string[],
  modules: StaffModule[],
  limit: number
): StaffModule[] {
  if (limit <= 0) return [];
  const result: StaffModule[] = [];
  for (const href of [...favorites, ...recent]) {
    const module = modules.find((entry) => entry.href === href);
    if (module && !result.includes(module)) result.push(module);
    if (result.length === limit) break;
  }
  return result;
}
