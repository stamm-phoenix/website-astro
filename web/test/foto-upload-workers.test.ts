import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelFotoUpload, resetFotoUpload, startFotoUpload } from '../src/lib/fotoUpload.svelte';
import { fotoUpload } from '../src/lib/fotoUploadState.svelte';
import { gate, json, stubFetch } from './fixtures/fetch-stub';

async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.fail('Timed out waiting for the upload worker');
}

test('three workers reserve renamed duplicates and send names in candidate order', async () => {
  const documentBefore = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: new EventTarget() });
  const first = gate<Response>();
  const second = gate<Response>();
  const third = gate<Response>();
  const uploadPath = '/intern/fotos/upload';
  const stub = stubFetch(({ path, body }) => {
    if (path === '/intern/fotos/ziel') return json({ path: 'Fotos' });
    const { name } = body as { name: string };
    if (name === 'B.jpg') return first.promise;
    if (name === 'C.jpg') return second.promise;
    if (name === 'D.jpg') return third.promise;
    return json({ name, exists: true });
  });
  const requests = (): unknown[] =>
    stub.calls.filter(({ path }) => path === uploadPath).map(({ body }) => body);

  try {
    const names = ['B.jpg', 'C.jpg', 'D.jpg', 'A.jpg', 'A (2).JPG', 'A (1).jpg', 'B (1).jpg'];
    const files = names.map((name) => new File(['photo'], name, { type: 'image/jpeg' }));
    startFotoUpload(files, { pfad: 'Fotos' }, 'Fotos');
    await until(() => requests().length >= 3);
    assert.deepEqual(requests(), [
      { pfad: 'Fotos', name: 'B.jpg', size: 5, belegt: ['B (1).jpg'] },
      { pfad: 'Fotos', name: 'C.jpg', size: 5 },
      { pfad: 'Fotos', name: 'D.jpg', size: 5 },
    ]);

    first.open(json({ name: 'a.JPG', exists: true }));
    await until(() => requests().length >= files.length);
    second.open(json({ name: 'C.jpg', exists: true }));
    third.open(json({ name: 'D.jpg', exists: true }));
    await until(() => fotoUpload.phase === 'finished');

    assert.deepEqual(requests().slice(3), [
      { pfad: 'Fotos', name: 'A.jpg', size: 5, belegt: ['A.jpg', 'A (1).jpg', 'A (2).jpg'] },
      { pfad: 'Fotos', name: 'A (2).JPG', size: 5 },
      { pfad: 'Fotos', name: 'A (1).jpg', size: 5 },
      { pfad: 'Fotos', name: 'B (1).jpg', size: 5 },
    ]);
    assert.equal(fotoUpload.items[0].name, 'a.JPG');
    assert.ok(fotoUpload.items.every((item) => item.status === 'skipped' && item.sent === 5));
  } finally {
    if (fotoUpload.phase === 'preparing' || fotoUpload.phase === 'running') {
      cancelFotoUpload();
      first.open(json({ name: 'B.jpg', exists: true }));
      second.open(json({ name: 'C.jpg', exists: true }));
      third.open(json({ name: 'D.jpg', exists: true }));
      await until(() => fotoUpload.phase === 'cancelled');
    }
    resetFotoUpload();
    stub.restore();
    if (documentBefore) Object.defineProperty(globalThis, 'document', documentBefore);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
