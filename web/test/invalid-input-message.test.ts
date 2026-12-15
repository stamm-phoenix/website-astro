import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ValidationError } from '../../api/lib/validation/errors';
import { INVALID_INPUT_MESSAGE, toApiError } from '../src/lib/apiError';

function rejection(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 400 });
}

describe('text of a rejected input', () => {
  test('is the default text of the API validation error', () => {
    assert.equal(new ValidationError({}).message, INVALID_INPUT_MESSAGE);
  });

  test('replaces an older text when fields are named', async () => {
    const error = await toApiError(
      rejection({
        code: 'INVALID',
        message: 'Alt.',
        fields: { name: 'Bitte einen Namen eingeben.' },
      }),
      true
    );
    assert.equal(error.message, INVALID_INPUT_MESSAGE);
    assert.deepEqual(error.fields, { name: 'Bitte einen Namen eingeben.' });
  });

  test('keeps the message of an error without field messages', async () => {
    const error = await toApiError(
      rejection({ code: 'INVALID', message: 'Das geht nicht.' }),
      true
    );
    assert.equal(error.message, 'Das geht nicht.');
  });
});
