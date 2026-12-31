import assert from 'node:assert/strict';
import test from 'node:test';
import { writeZip } from '../lib/zip';

test('local and central ZIP headers store the standard CRC-32 of each uncompressed entry', () => {
  const zip = writeZip([
    { name: 'Ä.txt', data: Buffer.from('123456789') },
    { name: 'empty', data: Buffer.alloc(0) },
  ]);
  let central = zip.readUInt32LE(zip.length - 6);
  for (const crc of [0xcbf43926, 0]) {
    const local = zip.readUInt32LE(central + 42);
    assert.equal(zip.readUInt32LE(local + 14), crc);
    assert.equal(zip.readUInt32LE(central + 16), crc);
    central += 46 + zip.readUInt16LE(central + 28);
  }
});
