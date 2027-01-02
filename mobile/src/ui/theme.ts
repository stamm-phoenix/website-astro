import { useColorScheme } from 'nitro-ui-renderer';
import { useAppearance } from './appearance';
import type { DesignStyle } from './style';

// Alle Farben als 0xRRGGBBAA. NitroUI reicht keine dynamischen Systemfarben durch. Die Flächen
// entsprechen deshalb fest den gruppierten Listen von iOS, tonalen Material-Flächen in DPSG-Blau
// und den neutralen Flächen von One UI.
const brandLight = {
  hero: 0x003056ff,
  onHero: 0xffffffff,
  onHeroMuted: 0xd5dfe8ff,
  heroAction: 0xecdfcbff,
  onHeroAction: 0x003056ff,
  action: 0x003056ff,
  onAction: 0xffffffff,
  tint: 0x003056ff,
  danger: 0x810a1aff,
  dangerSoft: 0xf7e3e5ff,
};

const brandDark: typeof brandLight = {
  ...brandLight,
  hero: 0x0d3350ff,
  action: 0xecdfcbff,
  onAction: 0x003056ff,
  tint: 0x8ccbecff,
  danger: 0xff8f88ff,
  dangerSoft: 0x3d1d1cff,
};

interface Surfaces {
  page: number;
  card: number;
  field: number;
  line: number;
  text: number;
  muted: number;
  /** Fläche der Android-Leiste und darin die Auswahl. */
  bar: number;
  indicator: number;
}

export type Theme = typeof brandLight & Surfaces;

const surfaces: Record<DesignStyle, { light: Surfaces; dark: Surfaces }> = {
  ios: {
    light: { page: 0xf2f2f7ff, card: 0xffffffff, field: 0xe3e3e9ff, line: 0xc6c6c8ff, text: 0x000000ff, muted: 0x5c5c61ff, bar: 0xffffffff, indicator: 0xd6e3eeff },
    dark: { page: 0x000000ff, card: 0x1c1c1eff, field: 0x1c1c1eff, line: 0x38383aff, text: 0xffffffff, muted: 0xa1a1a6ff, bar: 0x1c1c1eff, indicator: 0x1f4460ff },
  },
  material: {
    light: { page: 0xf1f4f9ff, card: 0xffffffff, field: 0xe1e8f0ff, line: 0xc3ccd6ff, text: 0x14202cff, muted: 0x4c5966ff, bar: 0xffffffff, indicator: 0xcfe0eeff },
    dark: { page: 0x0c1218ff, card: 0x1a232cff, field: 0x243240ff, line: 0x3b4854ff, text: 0xe4e9eeff, muted: 0xaab6c1ff, bar: 0x1a232cff, indicator: 0x1f4460ff },
  },
  'one-ui': {
    light: { page: 0xf4f4f6ff, card: 0xffffffff, field: 0xe6e6eaff, line: 0xe0e0e4ff, text: 0x171719ff, muted: 0x5f5f65ff, bar: 0xffffffff, indicator: 0xd1d2d6ff },
    dark: { page: 0x000000ff, card: 0x19191bff, field: 0x29292cff, line: 0x343437ff, text: 0xfafafcff, muted: 0xa8a8aeff, bar: 0x2b2c2cff, indicator: 0x474848ff },
  },
};

function palette({ light, dark }: { light: Surfaces; dark: Surfaces }): { light: Theme; dark: Theme } {
  return { light: { ...brandLight, ...light }, dark: { ...brandDark, ...dark } };
}

const themes: Record<DesignStyle, { light: Theme; dark: Theme }> = {
  ios: palette(surfaces.ios),
  material: palette(surfaces.material),
  'one-ui': palette(surfaces['one-ui']),
};

export function useTheme(): Theme {
  const { style } = useAppearance();
  return themes[style][useColorScheme() === 'dark' ? 'dark' : 'light'];
}
