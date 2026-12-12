import { app } from '@azure/functions';
import { staffHandler } from '../lib/handler';
import { ok } from '../lib/pflege-api';
import { leseReiseExport } from '../lib/reisetagebuch-export';
import { istZugang, zugang } from '../lib/reisetagebuch-http';

/**
 * GET: the files of a diary for the export as ZIP, which the browser builds itself from the
 * originals (docs/reisetagebuch.md, „Export“). Everyone with access may export.
 */
export const ReiseExport = staffHandler('reisetagebuch', async (request, _context, principal) => {
  const z = await zugang(request, principal);
  if (!istZugang(z)) return z;
  return ok({ dateien: await leseReiseExport(z.tagebuchId) });
});

app.http('internReisetagebuchExport', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/reisetagebuch/{id:int}/export',
  handler: ReiseExport,
});
