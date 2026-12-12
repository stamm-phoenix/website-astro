import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { TestContext } from 'node:test';
import sharp from 'sharp';
import * as blobStorage from '../lib/blob-storage';
import { dbTest } from './fixtures/database';
import {
  erkenneVideoTyp,
  leseBereich,
  leseVideoUpload,
  passtZuVideoTyp,
} from '../lib/reisetagebuch-videos';
import {
  validateReiseVideoFertig,
  validateReiseVideoStart,
} from '../lib/validation/reisetagebuch-videos';
import { ValidationError } from '../lib/validation/errors';
import {
  ReiseVideoFertig,
  ReiseVideoStart,
  ReiseVideoTeil,
} from '../endpoints/intern-reisetagebuch-videos';
import { ReiseFotoItem } from '../endpoints/intern-reisetagebuch-beitraege';
import { REISE_VIDEO_TEIL_BYTES, type ReiseFoto } from '../lib/reisetagebuch-model';
import { ANNA, beitrag, call, neuesTagebuch, setup, tagebuch } from './fixtures/reisetagebuch';

test('a range is read within the video and cut to short answers', () => {
  assert.deepEqual(leseBereich('bytes=0-', 100), { start: 0, ende: 99 });
  assert.deepEqual(leseBereich('bytes=10-19', 100), { start: 10, ende: 19 });
  assert.deepEqual(leseBereich('bytes=-10', 100), { start: 90, ende: 99 });
  assert.deepEqual(leseBereich('bytes=50-500', 100), { start: 50, ende: 99 });
  assert.equal(leseBereich('bytes=100-', 100), undefined);
  assert.equal(leseBereich('bytes=-', 100), undefined);
  assert.equal(leseBereich('items=0-1', 100), undefined);
  assert.deepEqual(leseBereich('bytes=0-', 100 * 1024 * 1024), {
    start: 0,
    ende: 8 * 1024 * 1024 - 1,
  });
});

test('videos are recognised by their first bytes, uploads by their ID', () => {
  assert.equal(erkenneVideoTyp(new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypisom')])), 'iso');
  assert.equal(erkenneVideoTyp(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0])), 'webm');
  assert.equal(erkenneVideoTyp(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), undefined);
  // Older QuickTime files start with other boxes
  assert.equal(
    erkenneVideoTyp(new Uint8Array([0, 0, 0, 8, ...Buffer.from('wide'), 0, 0, 0, 0])),
    'iso'
  );
  assert.equal(passtZuVideoTyp(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0]), 'mov'), false);
  assert.deepEqual(leseVideoUpload('f17970000000001234.mov'), {
    datei: 'f17970000000001234',
    typ: 'mov',
  });
  assert.equal(leseVideoUpload('../f1.mp4'), undefined);
  assert.equal(leseVideoUpload('f17970000000001234.exe'), undefined);
});

test('video uploads are checked with German messages; camera data that makes no sense is dropped', () => {
  assert.deepEqual(validateReiseVideoStart({ typ: 'mp4', bytes: 1000 }), {
    typ: 'mp4',
    bytes: 1000,
  });
  try {
    validateReiseVideoStart({ typ: 'avi', bytes: 600 * 1024 * 1024 });
    assert.fail('expected an error');
  } catch (error: unknown) {
    assert.ok(error instanceof ValidationError);
    assert.ok(error.fields.typ);
    assert.equal(error.fields.bytes, 'Das Video ist zu groß (höchstens 500 MB).');
  }
  assert.deepEqual(
    validateReiseVideoFertig({ bytes: 5, name: 'a\u0007b.mp4', dauerMs: -1, lat: 59, lon: 'x' }),
    {
      bytes: 5,
      name: 'ab.mp4',
      dauerMs: null,
      aufgenommenAm: null,
      lat: null,
      lon: null,
    }
  );
});

/** Blob Storage in memory with staged parts and reads of a range. */
function speicher(t: TestContext): Map<string, Buffer> {
  const blobs = setup(t);
  const teile = new Map<string, Map<number, Buffer>>();
  t.mock.method(
    blobStorage,
    'stageBlobPart',
    async (name: string, index: number, bytes: Uint8Array) => {
      const liste = teile.get(name) ?? new Map<number, Buffer>();
      liste.set(index, Buffer.from(bytes));
      teile.set(name, liste);
    }
  );
  t.mock.method(blobStorage, 'listStagedParts', async (name: string) =>
    [...(teile.get(name) ?? new Map<number, Buffer>()).entries()]
      .map(([index, bytes]) => ({ index, size: bytes.length }))
      .sort((a, b) => a.index - b.index)
  );
  t.mock.method(blobStorage, 'commitStagedBlob', async (name: string, count: number) => {
    if (blobs.has(name)) return false;
    const liste = teile.get(name)!;
    blobs.set(name, Buffer.concat(Array.from({ length: count }, (_, i) => liste.get(i)!)));
    teile.delete(name);
    return true;
  });
  t.mock.method(blobStorage, 'blobSize', async (name: string) => blobs.get(name)?.length);
  t.mock.method(
    blobStorage,
    'openBlobPart',
    async (name: string, offset: number, count?: number) => {
      const bytes = blobs.get(name);
      if (!bytes) return undefined;
      const teil = bytes.subarray(offset, count === undefined ? undefined : offset + count);
      return { stream: Readable.from([teil]), length: teil.length, size: bytes.length };
    }
  );
  return blobs;
}

dbTest('a video goes up in parts, gets its still image and plays in parts', async (t) => {
  const blobs = speicher(t);
  const id = await neuesTagebuch();
  const video = Buffer.concat([
    Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypisom')]),
    Buffer.alloc(REISE_VIDEO_TEIL_BYTES + 100, 7),
  ]);
  const start = await call(ReiseVideoStart, {
    login: ANNA,
    method: 'POST',
    params: { id: String(id) },
    body: { typ: 'mp4', bytes: video.length },
  });
  assert.equal(start.status, 201);
  const { upload } = start.jsonBody as { upload: string };
  for (const [index, von] of [0, REISE_VIDEO_TEIL_BYTES].entries()) {
    const teil = await call(ReiseVideoTeil, {
      login: ANNA,
      method: 'PUT',
      params: { id: String(id), upload, index: String(index) },
      body: new Uint8Array(video.subarray(von, von + REISE_VIDEO_TEIL_BYTES)),
    });
    assert.equal(teil.status, 204);
  }
  const standbild = await sharp({
    create: { width: 1920, height: 1080, channels: 3, background: '#2f6b3a' },
  })
    .jpeg()
    .toBuffer();
  const fertig = await call(ReiseVideoFertig, {
    login: ANNA,
    method: 'POST',
    params: { id: String(id), upload },
    body: {
      bytes: video.length,
      name: 'IMG_1.mp4',
      dauerMs: 12000,
      standbild: standbild.toString('base64'),
    },
  });
  assert.equal(fertig.status, 201, JSON.stringify(fertig.jsonBody));
  const foto = fertig.jsonBody as ReiseFoto;
  assert.deepEqual(foto.video, { dauerMs: 12000 });
  assert.deepEqual([foto.breite, foto.hoehe], [1920, 1080]);
  assert.equal([...blobs.keys()].filter((name) => name.includes(upload.split('.')[0])).length, 3);

  // Finishing into the folder of a recorded video touches nothing
  const nochmal = await call(ReiseVideoFertig, {
    login: ANNA,
    method: 'POST',
    params: { id: String(id), upload: upload.replace('.mp4', '.mov') },
    body: { bytes: video.length },
  });
  assert.equal(nochmal.status, 409);
  assert.equal([...blobs.keys()].filter((name) => name.includes(upload.split('.')[0])).length, 3);

  await beitrag(id, [foto.id]);
  assert.deepEqual((await tagebuch(id)).beitraege[0].fotos[0].video, { dauerMs: 12000 });
  const teil = await call(ReiseFotoItem, {
    login: ANNA,
    method: 'GET',
    params: { id: String(id), fotoId: String(foto.id) },
    query: `/x?groesse=video`,
  });
  // Without a Range header the whole video comes
  assert.equal(teil.status, 200);
  assert.equal((teil.headers as Record<string, string>)['Content-Type'], 'video/mp4');
});

dbTest('missing parts and files that are no video are refused', async (t) => {
  speicher(t);
  const id = await neuesTagebuch();
  const fertig = (upload: string, bytes: number) =>
    call(ReiseVideoFertig, {
      login: ANNA,
      method: 'POST',
      params: { id: String(id), upload },
      body: { bytes },
    });
  assert.equal((await fertig('f17970000000000001.mp4', 10)).status, 409);
  // A file that is no video is refused at its first part, before the rest goes up
  const keinVideo = new Uint8Array(Buffer.from('<html>kein Video</html>'));
  const teil = await call(ReiseVideoTeil, {
    login: ANNA,
    method: 'PUT',
    params: { id: String(id), upload: 'f17970000000000002.mp4', index: '0' },
    body: keinVideo,
  });
  assert.equal(teil.status, 415);
  assert.equal((await fertig('f17970000000000002.mp4', keinVideo.length)).status, 409);
});
