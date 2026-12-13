import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bildInhalt,
  dauerText,
  istVideo,
  standbildZeiten,
  videoAngaben,
  videoTyp,
} from '../src/lib/reiseVideoUpload';
import { folienDauer } from '../src/lib/reisePraesentation';
import type { ReiseBeitrag } from '../../api/lib/reisetagebuch-model';

test('videos are told apart by type or name; other files are no video', () => {
  assert.equal(videoTyp({ type: 'video/quicktime', name: 'IMG_1.MOV' }), 'mov');
  assert.equal(videoTyp({ type: '', name: 'clip.mp4' }), 'mp4');
  assert.equal(videoTyp({ type: 'video/webm', name: 'a' }), 'webm');
  assert.equal(videoTyp({ type: 'video/x-msvideo', name: 'a.avi' }), undefined);
  assert.equal(istVideo({ type: 'video/x-msvideo', name: 'a.avi' }), true);
  assert.equal(istVideo({ type: 'image/jpeg', name: 'a.jpg' }), false);
});

test('a video takes the time of its file as the day it was taken', () => {
  const zeit = new Date(2026, 6, 24, 9, 5, 0).getTime();
  assert.deepEqual(videoAngaben({ lastModified: zeit }), {
    aufgenommenAm: '2026-07-24T09:05:00',
    lat: null,
    lon: null,
  });
  assert.equal(videoAngaben({ lastModified: 0 }).aufgenommenAm, null);
});

test('lengths read like a clock, and a video slide stays until the video ends', () => {
  assert.equal(dauerText(65_400), '1:05');
  assert.equal(dauerText(null), '');
  const beitrag = { titel: '', text: '' } as ReiseBeitrag;
  const foto = (dauerMs: number | null) => ({
    art: 'foto' as const,
    beitrag,
    nummer: 1,
    anzahl: 1,
    foto: {
      id: 1,
      breite: 1,
      hoehe: 1,
      aufgenommenAm: null,
      lat: null,
      lon: null,
      video: { dauerMs },
    },
  });
  assert.equal(folienDauer(foto(12_000)), 13);
  assert.equal(folienDauer(foto(600_000)), 120);
  assert.equal(folienDauer(foto(null)), 31);
});

test('a still image is empty while transparent, dark when almost black, otherwise a picture', () => {
  const bild = (r: number, a: number) =>
    new Uint8ClampedArray(Array.from({ length: 64 }, () => [r, r, r, a]).flat());
  assert.equal(bildInhalt(bild(200, 0)), 'leer');
  assert.equal(bildInhalt(bild(5, 255)), 'dunkel');
  assert.equal(bildInhalt(bild(120, 255)), 'bild');
});

test('the still image is tried about a second in, then further into the video', () => {
  assert.deepEqual(standbildZeiten(20), [1, 5, 10]);
  assert.deepEqual(standbildZeiten(1), [0.5, 0.25]);
  assert.deepEqual(standbildZeiten(0), [0]);
});
