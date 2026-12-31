import releaseData from './releases.json';
import type { Release } from './releases';

/** Release metadata committed with the site version. */
export const RELEASES: Release[] = releaseData;

interface FooterVersion {
  label: string;
  href: string | null;
}

export function footerVersion(
  commit: string | null,
  releases: readonly Release[] = RELEASES
): FooterVersion | null {
  const version = releases.at(-1)?.version;
  if (!version) return commit ? { label: commit.slice(0, 7), href: null } : null;
  return {
    label: version,
    href: `https://github.com/stamm-phoenix/website-astro/releases/tag/${version}`,
  };
}
