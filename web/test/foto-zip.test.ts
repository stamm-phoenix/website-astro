import assert from 'node:assert/strict';
import test from 'node:test';
import { buildZip, crc32 } from '../src/lib/fotoZip.ts';

test('crc32 matches the reference value and continues over parts', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
  assert.equal(crc32(bytes.slice(4), crc32(bytes.slice(0, 4))), 0xcbf43926);
});

test('crc32 handles unaligned views, every eight-byte tail and random stream splits', () => {
  const fixture = Uint8Array.from(
    { length: 65_536 + 7 },
    (_, i) => (i * 73) ^ (i >>> 3) ^ (i >>> 11)
  );
  // Python zlib.crc32 over the first 65,536 through 65,543 fixture bytes.
  const expected = [
    0xd8935b67, 0x3a62a8e5, 0x3636422e, 0x2b8d06a0, 0x2e90eaf7, 0xf698dcc1, 0x36fab85a, 0x40e69bae,
  ];
  let seed = 0x12345678;
  for (let offset = 0; offset < 8; offset++) {
    const padded = new Uint8Array(fixture.length + 16).fill(0xff);
    padded.set(fixture, offset);
    for (const [tail, checksum] of expected.entries()) {
      const bytes = padded.subarray(offset, offset + 65_536 + tail);
      assert.equal(crc32(bytes), checksum, `offset ${offset}, tail ${tail}`);
      let crc = 0;
      for (let start = 0; start < bytes.length;) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const end = start + 1 + (seed >>> 23);
        crc = crc32(bytes.subarray(start, end), crc);
        start = end;
      }
      assert.equal(crc, checksum, `split input, offset ${offset}, tail ${tail}`);
      assert.equal(crc32(bytes.subarray(0, 0), crc), checksum);
    }
  }
});

test('buildZip stores each file with its name and a central directory', async () => {
  const data = new TextEncoder().encode('Hallo');
  const zip = new Uint8Array(
    await buildZip([
      { name: 'Ä.jpg', data: new Blob([data]), crc: crc32(data), modified: new Date(2026, 6, 1) },
    ]).arrayBuffer()
  );
  const view = new DataView(zip.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 1);
  const name = new TextDecoder().decode(zip.slice(30, 30 + view.getUint16(26, true)));
  assert.equal(name, 'Ä.jpg');
  assert.equal(new TextDecoder().decode(zip.slice(30 + 6, 30 + 6 + 5)), 'Hallo');
});
