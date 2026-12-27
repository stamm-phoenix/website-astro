import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFotoUploadNameAllocator,
  selectFotoFiles,
  uploadName,
} from '../src/lib/fotoAuswahl.ts';
import { numberedName } from '../src/lib/fotoPfade.ts';

function referenceNames(files: File[]): string[] {
  const taken = new Set<string>();
  return files.map((file, index) => {
    const base = uploadName(file, index);
    let name = base;
    for (let suffix = 1; taken.has(name.toLowerCase()); suffix++) {
      name = numberedName(base, suffix);
    }
    taken.add(name.toLowerCase());
    return name;
  });
}

test('pre-numbered files reserve names while a new batch starts fresh', () => {
  const files = ['image (2).jpg', 'image.jpg', 'IMAGE.JPG', 'image.jpg', 'image (1).jpg'].map(
    (name) => new File(['x'], name)
  );
  const expected = [
    'image (2).jpg',
    'image.jpg',
    'IMAGE (1).JPG',
    'image (3).jpg',
    'image (1) (1).jpg',
  ];
  assert.deepEqual(files.map(createFotoUploadNameAllocator()), expected);
  assert.deepEqual(files.map(createFotoUploadNameAllocator()), expected);
});

test('equal lowercased bases can produce different names after truncation', () => {
  const stem = 'x'.repeat(111);
  const files = ['İ', 'İ', 'i\u0307'].map((end) => new File(['x'], `${stem}${end}.jpg`));
  assert.deepEqual(files.map(createFotoUploadNameAllocator()), [
    `${stem}İ.jpg`,
    `${stem}İ (1).jpg`,
    `${stem}i (1).jpg`,
  ]);
});

test('allocation matches the original names in seeded batches with varied collisions', () => {
  const longStem = `${'x'.repeat(111)}📷`;
  const names = [
    'image.jpg',
    'IMAGE.JPG',
    'image (1).jpg',
    'IMAGE (3).jpg',
    'Ä Foto.jpg',
    'A\u0308:Foto.jpg',
    `${longStem}a.jpg`,
    `${longStem}b.jpg`,
    `${'x'.repeat(111)} (1).jpg`,
    `${'Ü'.repeat(130)}.JPG`,
    'Foto 1.jpg',
    '_vti_Foto.jpg',
    'Geteiltes Foto',
  ];
  let seed = 42;
  for (let batch = 0; batch < 24; batch++) {
    const picked = Array.from({ length: 240 }, (_, index) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const name = names[seed % (names.length + 4)] ?? `DSC_${index}.jpg`;
      return new File(['x'], name, { type: 'image/jpeg', lastModified: index });
    });
    const { files } = selectFotoFiles(picked);
    const actual = files.map(createFotoUploadNameAllocator());
    assert.equal(files.length, picked.length);
    assert.deepEqual(actual, referenceNames(files));
    assert.equal(new Set(actual.map((name) => name.toLowerCase())).size, files.length);
  }
});

test('keeps 1,000 unique camera filenames in selection order', () => {
  const files = Array.from(
    { length: 1000 },
    (_, index) => new File(['x'], `IMG_${1000 - index}.JPG`)
  );
  assert.deepEqual(
    files.map(createFotoUploadNameAllocator()),
    files.map((file) => file.name)
  );
});
