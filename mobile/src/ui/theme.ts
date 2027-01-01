import { useColorScheme } from 'nitro-ui-renderer';

// Die Werte entsprechen den Tokens in web/src/styles/global.css, als 0xRRGGBBAA.
const light = {
  page: 0xf8f5efff,
  surface: 0xffffffff,
  field: 0xf6f0e6ff,
  line: 0xd9cfbfff,
  heading: 0x003056ff,
  text: 0x14202cff,
  muted: 0x5c5751ff,
  action: 0x003056ff,
  onAction: 0xffffffff,
  link: 0x003056ff,
  accent: 0x810a1aff,
  danger: 0x810a1aff,
  dangerSoft: 0xf7e3e5ff,
  warning: 0x8a4a00ff,
  warningSoft: 0xfff1e0ff,
};

export type Theme = typeof light;

const dark: Theme = {
  page: 0x181614ff,
  surface: 0x22201dff,
  field: 0x2e2b27ff,
  line: 0x4a443dff,
  heading: 0xecdfcbff,
  text: 0xebe6dfff,
  muted: 0xb9b2a9ff,
  action: 0xecdfcbff,
  onAction: 0x003056ff,
  link: 0x93c2e1ff,
  accent: 0xec5a63ff,
  danger: 0xff8f88ff,
  dangerSoft: 0x3d1d1cff,
  warning: 0xf7c27aff,
  warningSoft: 0x3b2f1cff,
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
