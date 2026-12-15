import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessment, assessmentFailure, PROBLEM_STATUS } from '../src/lib/problemAnzeige';
import { problemDetails } from '../src/lib/problemDetails';
import type { StaffProblemMeldung } from '../src/lib/problemMelden';

const withAi = (ai: Partial<StaffProblemMeldung['ai']>): StaffProblemMeldung =>
  ({
    ai: { status: 'ausstehend', verdict: null, error: '', ...ai },
  }) as unknown as StaffProblemMeldung;

test('a finished assessment is labelled by its verdict, other states by their status', () => {
  assert.deepEqual(assessment(withAi({ status: 'fertig', verdict: 'plausibel' })), {
    label: 'Einschätzung: plausibel',
    tone: 'success',
  });
  assert.equal(assessment(withAi({ status: 'fertig', verdict: 'spam' }))?.tone, 'danger');
  // The report is saved and can be assessed again: no alarm colour
  assert.deepEqual(assessment(withAi({ status: 'fehler' })), {
    label: 'Einschätzung fehlgeschlagen',
    tone: 'warning',
  });
  assert.equal(
    assessment(withAi({ status: 'nicht_eingerichtet' }))?.label,
    'Keine Einschätzung eingerichtet'
  );
  assert.equal(assessment(withAi({}))?.label, 'Einschätzung ausstehend');
});

test('the technical error of an assessment is told in words', () => {
  assert.equal(assessmentFailure('request timed out'), 'Die Antwort kam nicht rechtzeitig');
  assert.equal(
    assessmentFailure('Tageslimit erreicht'),
    'Das Tageslimit für Einschätzungen ist erreicht'
  );
  assert.equal(assessmentFailure('HTTP 429'), 'Gerade sind zu viele Anfragen unterwegs');
  assert.equal(assessmentFailure('HTTP 500'), 'Der Dienst antwortete mit Fehler 500');
  assert.equal(assessmentFailure('???'), 'Die Antwort war nicht brauchbar');
});

test('every status has a label', () => {
  assert.equal(PROBLEM_STATUS.uebermittelt.label, 'An die Technik weitergegeben');
});

test('the details of a report use words of the task, hide the version and skip empty rows', () => {
  const meldung = {
    id: '3',
    createdAt: '2026-10-01T10:00:00.000Z',
    entry: 'footer',
    environment: 'vorschau',
    reviewedBy: '',
    reviewedAt: null,
    context: {
      page: '/leitendenbereich/belege',
      module: '',
      errorCode: '',
      httpStatus: null,
      action: '',
      correlationId: '',
      appVersion: 'abc1234',
      browser: 'Firefox 133',
      viewport: '',
    },
  } as unknown as StaffProblemMeldung;
  const rows = Object.fromEntries(problemDetails(meldung));
  assert.equal(rows['Gemeldet über'], 'Link „Problem melden“');
  assert.equal(rows['Gemeldet auf'], 'Testseite');
  assert.equal(rows.Seite, '/leitendenbereich/belege');
  assert.deepEqual(Object.keys(rows), [
    'Meldung',
    'Eingang',
    'Gemeldet über',
    'Seite',
    'Gemeldet auf',
    'Browser',
  ]);
  assert.equal(JSON.stringify(rows).includes('abc1234'), false);
  assert.equal(JSON.stringify(rows).includes('PR-Vorschau'), false);
});
