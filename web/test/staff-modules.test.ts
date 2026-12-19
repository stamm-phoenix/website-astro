import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAFF_MODULE_SECTIONS } from '../src/lib/staffSections';
import { STAFF_MODULES } from '../src/lib/staffModuleList';

test('each module has exactly one topic in the menu and on the start page', () => {
  const listed = STAFF_MODULE_SECTIONS.flatMap((section) => section.modules.map((m) => m.href));
  assert.deepEqual(listed.sort(), STAFF_MODULES.map((module) => module.href).sort());
});
