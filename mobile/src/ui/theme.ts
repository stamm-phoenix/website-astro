import { Platform } from 'nitro-ui-core';
import { useColorScheme } from 'nitro-ui-renderer';

// Alle Farben als 0xRRGGBBAA. NitroUI reicht keine dynamischen Systemfarben durch. Die Flächen
// entsprechen deshalb fest den gruppierten Listen von iOS und tonalen Material-Flächen in DPSG-Blau.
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

const surfaces = Platform.select({
  ios: {
    light: { page: 0xf2f2f7ff, card: 0xffffffff, field: 0xe3e3e9ff, line: 0xc6c6c8ff, text: 0x000000ff, muted: 0x5c5c61ff, indicator: 0xd6e3eeff },
    dark: { page: 0x000000ff, card: 0x1c1c1eff, field: 0x1c1c1eff, line: 0x38383aff, text: 0xffffffff, muted: 0xa1a1a6ff, indicator: 0x1f4460ff },
  },
  android: {
    light: { page: 0xf1f4f9ff, card: 0xffffffff, field: 0xe1e8f0ff, line: 0xc3ccd6ff, text: 0x14202cff, muted: 0x4c5966ff, indicator: 0xcfe0eeff },
    dark: { page: 0x0c1218ff, card: 0x1a232cff, field: 0x243240ff, line: 0x3b4854ff, text: 0xe4e9eeff, muted: 0xaab6c1ff, indicator: 0x1f4460ff },
  },
});

const light = { ...brandLight, ...surfaces.light };
const dark = { ...brandDark, ...surfaces.dark };

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
