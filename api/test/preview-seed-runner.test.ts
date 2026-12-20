import assert from 'node:assert/strict';
import test from 'node:test';
import { runSeedTracks } from '../lib/preview-seed-runner';

test('seed dependencies remain ordered while independent tracks overlap', async () => {
  const events: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await runSeedTracks([
    [
      {
        parallel: [
          [
            {
              name: 'parent',
              run: async () => {
                events.push('parent');
                await wait;
                events.push('parent finished');
              },
            },
          ],
          [
            {
              name: 'sibling',
              run: async () => {
                events.push('sibling');
                release();
              },
            },
          ],
        ],
      },
      {
        name: 'child',
        run: async () => {
          events.push('child');
        },
      },
    ],
    [
      {
        name: 'independent',
        run: async () => {
          events.push('independent');
        },
      },
    ],
  ]);
  assert.deepEqual(events, ['parent', 'sibling', 'independent', 'parent finished', 'child']);
});

test('failed seed waits for other tracks and does not run its dependent steps', async () => {
  const events: string[] = [];
  await assert.rejects(
    runSeedTracks([
      [
        {
          parallel: [
            [
              {
                name: 'bad',
                run: async () => {
                  throw new Error('seed failed');
                },
              },
            ],
            [
              {
                name: 'sibling',
                run: async () => {
                  await new Promise<void>((resolve) => setImmediate(resolve));
                  events.push('sibling finished');
                },
              },
            ],
          ],
        },
        {
          name: 'dependent',
          run: async () => {
            events.push('dependent');
          },
        },
      ],
      [
        {
          name: 'other',
          run: async () => {
            await new Promise<void>((resolve) => setImmediate(resolve));
            events.push('other finished');
          },
        },
      ],
    ]),
    /seed failed/
  );
  assert.deepEqual(events.sort(), ['other finished', 'sibling finished']);
});
