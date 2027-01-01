import { expect, test } from 'bun:test';
import { plainHtml } from './plainText';
import { asHtml } from './office/text';

test('preserves visible text with quoted attributes, implicit closing tags and character references', () => {
  expect(plainHtml('<ul><li title="a > b">K&auml;se<li>Obst&nbsp;&amp; Brot</ul>'))
    .toBe('• Käse\n• Obst & Brot');
  expect(plainHtml('2 < 3 und 4 > 1')).toBe('2 < 3 und 4 > 1');
});

test('excludes script, style, comments and hidden fragments even in unfinished documents', () => {
  expect(plainHtml('<head><title>Ort</title></head><style>.x{}</style>Hof<!--privat--><script>hidden'))
    .toBe('Hof');
  expect(plainHtml('A<template><p>B</p><script>hidden</script></template>C')).toBe('AC');
  expect(asHtml(plainHtml('&lt;script&gt;'))).toBe('<p>&lt;script&gt;</p>');
});
