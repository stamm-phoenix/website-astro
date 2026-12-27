import assert from 'node:assert/strict';
import test from 'node:test';
import { fotoGraph, listFotoFolder } from '../lib/fotos';

test('listFotoFolder sorts folders and files by German base names and preserves ties', async (t) => {
  const names = ['Lager 10', 'Ölmühle', 'Äpfel 02', 'Apfel 2', 'äpfel 2', 'Apfel 1'];
  t.mock.method(fotoGraph, 'driveId', async () => 'drive-1');
  t.mock.method(fotoGraph, 'get', async () => ({ folder: {} }));
  t.mock.method(fotoGraph, 'getAll', async () =>
    names.flatMap((name, index) => [
      { name: `${name}.jpg`, file: {}, id: `file-${index}` },
      { name, folder: {} },
    ])
  );

  const result = await listFotoFolder('');
  assert.ok(result);
  const expected = ['Apfel 1', 'Äpfel 02', 'Apfel 2', 'äpfel 2', 'Lager 10', 'Ölmühle'];
  assert.deepEqual(
    result.folders.map(({ name }) => name),
    expected
  );
  assert.deepEqual(
    result.files.map(({ name }) => name),
    expected.map((name) => `${name}.jpg`)
  );
});
