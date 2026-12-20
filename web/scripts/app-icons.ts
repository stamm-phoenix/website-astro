/**
 * Renders the icons of the installable Leitendenbereich (public/leitendenbereich.webmanifest),
 * the Apple touch icon and the icons of the Android app (../android, docs/android-app.md).
 * Run with: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=… bun scripts/app-icons.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = new URL('../', import.meta.url);
const androidRes = new URL('../android/app/src/main/res/', root);
const lily = readFileSync(new URL('src/assets/stammeslilie.svg', root), 'utf8');
const BACKGROUND = '#f8f5ef';

interface Icon {
  out: URL;
  size: number;
  padding: number;
  /** Without a background the platform draws its own behind the lily. */
  transparent?: boolean;
  /** Only the shape, for themed icons: the launcher colours it and ignores the colours. */
  monochrome?: boolean;
}

// `padding` is the share of the side kept free around the lily. Maskable icons and the Apple
// icon are cropped by the platform (circle, rounded square), so they need more space.
const WEB_ICONS: Icon[] = [
  { out: new URL('public/app-icon-192.png', root), size: 192, padding: 0.12 },
  { out: new URL('public/app-icon-1024.png', root), size: 1024, padding: 0.12 },
  { out: new URL('public/app-icon-512.png', root), size: 512, padding: 0.12 },
  { out: new URL('public/app-icon-maskable-512.png', root), size: 512, padding: 0.24 },
  { out: new URL('public/apple-touch-icon.png', root), size: 180, padding: 0.16 },
];

// The adaptive launcher icon: the lily as foreground on the colour `iconBackground`, and its
// shape as the monochrome layer of themed icons. The layer is 108dp; launchers show the middle
// 72dp and crop to a circle of 66dp, so the lily keeps the padding of the maskable web icon.
const ANDROID_DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const ANDROID_ICONS: Icon[] = [
  ...Object.entries(ANDROID_DENSITIES).map(([density, scale]) => ({
    out: new URL(`mipmap-${density}/ic_launcher_foreground.png`, androidRes),
    size: 108 * scale,
    padding: 0.24,
    transparent: true,
  })),
  ...Object.entries(ANDROID_DENSITIES).map(([density, scale]) => ({
    out: new URL(`mipmap-${density}/ic_launcher_monochrome.png`, androidRes),
    size: 108 * scale,
    padding: 0.24,
    transparent: true,
    monochrome: true,
  })),
  // Shown while the browser opens the app, on the dark `systemBar` colour like the web app.
  { out: new URL('drawable-nodpi/splash.png', androidRes), size: 512, padding: 0.12 },
];

// A vector icon avoids upscaling a small bitmap on high-density splash screens.
writeFileSync(
  new URL('public/app-icon.svg', root),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${BACKGROUND}"/><g style="--lily-color:#000000;--contour-color:#000000">${lily.replace('<svg ', '<svg x="210" y="123" width="604" height="778" ')}</g></svg>`
);

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
});
// Keeps every pixel without blue (black lily, orange and yellow phoenix) and drops the white
// inside the lily, which the monochrome layer would otherwise fill.
const MONOCHROME_FILTER = `<svg width="0" height="0" style="position:absolute"><filter id="mono"><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 -1 1 0"/></filter></svg>`;

for (const { out, size, padding, transparent, monochrome } of [...WEB_ICONS, ...ANDROID_ICONS]) {
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  :root { --lily-color: #000000; --contour-color: #000000; }
  * { margin: 0; box-sizing: border-box; }
  body { width: ${size}px; height: ${size}px; background: ${transparent ? 'transparent' : BACKGROUND}; display: flex; align-items: center; justify-content: center; }
  svg { height: ${Math.round(size * (1 - 2 * padding))}px; width: auto; ${monochrome ? 'filter: url(#mono);' : ''} }
</style></head><body>${monochrome ? MONOCHROME_FILTER : ''}${lily}</body></html>`;
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(html);
  const path = fileURLToPath(out);
  mkdirSync(dirname(path), { recursive: true });
  await page.screenshot({ path, omitBackground: transparent === true });
  await page.close();
}
await browser.close();
