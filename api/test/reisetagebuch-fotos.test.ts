import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import * as blobStorage from '../lib/blob-storage';
import { erkenneFotoTyp, reiseFotoBlobName, speichereReiseFoto } from '../lib/reisetagebuch-fotos';
import {
  darfBeitragAendern,
  darfSchreiben,
  darfVerwalten,
  siehtGesehen,
  reihenfolgeZwischen,
  sortiereBeitraege,
} from '../lib/reisetagebuch-model';
import { ortsName } from '../lib/reisetagebuch-orte';

test('roles: owners manage, co-authors write and change their own posts, visitors read', () => {
  assert.equal(darfVerwalten('besitzer'), true);
  assert.equal(darfVerwalten('autor'), false);
  assert.equal(darfSchreiben('autor'), true);
  assert.equal(darfSchreiben('besucher'), false);
  assert.equal(
    darfBeitragAendern('besitzer', { autoren: [{ login: 'b@x.test' }] }, 'a@x.test'),
    true
  );
  assert.equal(darfBeitragAendern('autor', { autoren: [{ login: 'A@x.test' }] }, 'a@x.test'), true);
  assert.equal(
    darfBeitragAendern('autor', { autoren: [{ login: 'b@x.test' }] }, 'a@x.test'),
    false
  );
  assert.equal(
    darfBeitragAendern('besucher', { autoren: [{ login: 'a@x.test' }] }, 'a@x.test'),
    false
  );
  // A co-author who changed a post of someone else is one of its authors
  const zwei = { autoren: [{ login: 'b@x.test' }, { login: 'a@x.test' }] };
  assert.equal(darfBeitragAendern('autor', zwei, 'a@x.test'), true);
  // Guests get no logins, so an empty login is nobody
  assert.equal(darfBeitragAendern('autor', { autoren: [{ login: '' }] }, ''), false);
  assert.equal(siehtGesehen('besucher'), false);
  assert.equal(siehtGesehen('autor'), true);
});

test('the timeline sorts by day, then by the order within the day, then by writing', () => {
  const sorted = sortiereBeitraege([
    { id: 3, datum: '2026-07-25', reihenfolge: 1024 },
    { id: 2, datum: '2026-07-24', reihenfolge: 2048 },
    { id: 1, datum: '2026-07-25', reihenfolge: 2048 },
    { id: 4, datum: '2026-07-25', reihenfolge: 1024 },
  ]);
  assert.deepEqual(
    sorted.map((b) => b.id),
    [2, 3, 4, 1]
  );
});

test('a post goes into the gap between two posts; without a gap the day is numbered anew', () => {
  assert.equal(reihenfolgeZwischen(undefined, undefined), 1024);
  assert.equal(reihenfolgeZwischen(1024, undefined), 2048);
  assert.equal(reihenfolgeZwischen(undefined, 1024), 0);
  assert.equal(reihenfolgeZwischen(1024, 2048), 1536);
  assert.equal(reihenfolgeZwischen(1024, 1025), null);
});

test('photo formats are recognised from their bytes; HEIC is named so the page can explain it', async () => {
  const jpeg = await sharp({
    create: { width: 4, height: 4, channels: 3, background: '#000' },
  })
    .jpeg()
    .toBuffer();
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } })
    .png()
    .toBuffer();
  const webp = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } })
    .webp()
    .toBuffer();
  assert.equal(erkenneFotoTyp(jpeg), 'jpg');
  assert.equal(erkenneFotoTyp(png), 'png');
  assert.equal(erkenneFotoTyp(webp), 'webp');
  const heic = new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypheic'), 0, 0, 0, 0]);
  assert.equal(erkenneFotoTyp(heic), 'heic');
  assert.equal(erkenneFotoTyp(new TextEncoder().encode('<svg></svg> padding')), undefined);
});

test('a photo is stored as original and two WebP sizes, turned as the camera held it', async (t) => {
  const blobs = new Map<string, { bytes: Buffer; type: string }>();
  t.mock.method(blobStorage, 'putBlob', async (name: string, bytes: Uint8Array, type: string) => {
    blobs.set(name, { bytes: Buffer.from(bytes), type });
  });
  // 3000 × 2000, taken with the camera turned (EXIF orientation 6: shown upright as 2000 × 3000)
  const original = await sharp({
    create: { width: 3000, height: 2000, channels: 3, background: '#003056' },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const groesse = await speichereReiseFoto(7, 'f1', 'jpg', original);
  assert.deepEqual(groesse, { breite: 1365, hoehe: 2048 });
  assert.deepEqual([...blobs.keys()].sort(), [
    'reise/7/f1/gross.webp',
    'reise/7/f1/klein.webp',
    'reise/7/f1/original.jpg',
  ]);
  assert.equal(reiseFotoBlobName(7, 'f1', 'original', 'jpg'), 'reise/7/f1/original.jpg');
  assert.ok(blobs.get('reise/7/f1/original.jpg')?.bytes.equals(original));
  const klein = await sharp(blobs.get('reise/7/f1/klein.webp')?.bytes).metadata();
  assert.equal(klein.format, 'webp');
  assert.equal(Math.max(klein.width ?? 0, klein.height ?? 0), 640);
  assert.equal(klein.orientation, undefined);
});

test('a file sharp cannot read stores nothing', async (t) => {
  const put = t.mock.method(blobStorage, 'putBlob', async () => undefined);
  const kaputt = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(await speichereReiseFoto(7, 'f2', 'jpg', kaputt), undefined);
  assert.equal(put.mock.callCount(), 0);
});

test('a found place is named by town and country, or by its address', () => {
  const feature = {
    geometry: { coordinates: [17.6389, 59.8586] as [number, number] },
    properties: {
      address: {
        formattedAddress: 'Uppsala, Uppsala län, Schweden',
        locality: 'Uppsala',
        adminDistricts: [{ name: 'Uppsala län', shortName: 'C' }],
        countryRegion: { name: 'Schweden', ISO: 'SE' },
      },
    },
  };
  assert.equal(ortsName(feature, true), 'Uppsala, Schweden');
  assert.equal(ortsName(feature, false), 'Uppsala, Uppsala län, Schweden');
});
