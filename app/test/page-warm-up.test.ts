import { expect, test } from 'bun:test';
import { pageWarmUps } from '../src/lib/server/pageWarmUp';

const LEITENDE = ['authenticated', 'team_leitende'];
const warmUps = (path: string, roles = LEITENDE): string[] =>
  [...pageWarmUps(new URL(path, 'https://example.org'), roles)].sort();

test('the start page reads the mailboxes and CampFlow ahead', () => {
  expect(warmUps('/leitendenbereich')).toEqual(['campflow', 'mailboxes']);
  expect(warmUps('/leitendenbereich/')).toEqual(['campflow', 'mailboxes']);
});

test('other pages read only what they show', () => {
  expect(warmUps('/leitendenbereich/email')).toEqual(['mailboxes']);
  for (const path of ['aktionen', 'belege', 'beitraege', 'abrechnung', 'abrechnung/evt_Ab12'])
    expect(warmUps(`/leitendenbereich/${path}`)).toEqual(['campflow']);
  for (const path of ['inventur', 'qr-code', 'gibt-es-nicht'])
    expect(warmUps(`/leitendenbereich/${path}`)).toEqual([]);
});

test('what only some teams may see is not read for the others', () => {
  expect(warmUps('/leitendenbereich/kostenstellen')).toEqual([]);
  expect(warmUps('/leitendenbereich/kostenstellen', [...LEITENDE, 'team_kasse'])).toEqual([
    'campflow',
  ]);
});
