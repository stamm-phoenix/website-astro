import { STUFE_KEYS } from '../../../api/lib/aktion-stufen';

export const GROUP_EMOJIS = {
  woelflinge: '🟠',
  jupfis: '🔵',
  pfadis: '🟢',
  rover: '🔴',
} as const;

export type GroupKey = keyof typeof GROUP_EMOJIS;

export const GROUP_LABELS: Record<GroupKey, string> = {
  woelflinge: 'Wölflinge',
  jupfis: 'Jungpfadfinder',
  pfadis: 'Pfadfinder',
  rover: 'Rover',
};

/**
 * Maps API stufe names (German, with umlauts) to lowercase filter keys used in URLs.
 * The filter keys are lowercase because they are used in URL query parameters, and
 * "jupfis"/"pfadis" are shorter abbreviations matching the established E2E test expectations.
 */
export const stufeToFilterKey: Record<string, GroupKey> = Object.fromEntries(
  Object.entries(STUFE_KEYS).map(([key, stufe]) => [stufe, key as GroupKey])
);

/**
 * Converts an array of API stufe names to their corresponding filter keys.
 */
export function stufeToFilterKeys(stufen: string[]): GroupKey[] {
  return stufen
    .map((s: string) => stufeToFilterKey[s])
    .filter((key: GroupKey | undefined): key is GroupKey => key !== undefined);
}
