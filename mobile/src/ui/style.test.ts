import { expect, test } from 'bun:test';
import { resolveAndroidStyle } from './style';

test('Automatisch wählt One UI nur auf Samsung-Geräten', () => {
  expect(resolveAndroidStyle('auto', 'samsung')).toBe('one-ui');
  expect(resolveAndroidStyle('auto', 'Samsung ')).toBe('one-ui');
  expect(resolveAndroidStyle('auto', 'Google')).toBe('material');
  expect(resolveAndroidStyle('auto', '')).toBe('material');
});

test('eine ausdrückliche Auswahl gilt auf jedem Gerät', () => {
  expect(resolveAndroidStyle('material', 'samsung')).toBe('material');
  expect(resolveAndroidStyle('one-ui', 'Google')).toBe('one-ui');
});
