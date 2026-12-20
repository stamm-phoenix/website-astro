import {
  seedPreviewReisetagebuch,
  seedPreviewReisetagebuchGaeste,
  seedPreviewReisetagebuchKarte,
  seedPreviewReisetagebuchAutoren,
  seedPreviewReisetagebuchResonanz,
  seedPreviewReisetagebuchUnterwegs,
} from '../lib/db-preview-reisetagebuch';
import { seedPreviewVerleih } from '../lib/db-preview-verleih';
import { seedPreviewContentReviews } from '../lib/db-preview-content-review';
import { seedPreviewAktionen } from '../lib/db-preview-aktionen';
import { seedPreviewStaffUsage } from '../lib/staff-usage-preview';
import { seedPreviewProtokolle, seedPreviewProtokollEditor } from '../lib/db-preview-protokolle';
import { seedPreviewTasks } from '../lib/db-preview-aufgaben';
import { seedPreviewAttendance } from '../lib/db-preview-anwesenheit';
import {
  seedPreviewPersonen,
  seedPreviewStaffChangelogSeen,
  seedPreviewStaffFavorites,
  seedPreviewStaffRecent,
  seedPreviewStaffSettings,
  seedPreviewAbrechnungEingabe,
} from '../lib/db-preview-staff';
import {
  seedPreviewAktionenOhneZuschuss,
  seedPreviewKeineAktionen,
} from '../lib/db-preview-aktion-art';
import { seedPreviewSammel } from '../lib/db-preview-sammel';
import { seedPreviewAbstimmungen } from '../lib/db-preview-abstimmungen';
import {
  seedPreviewEssensplanung,
  seedPreviewEssensplanungPlanung,
  seedPreviewEssensplanungGerichte,
  seedPreviewEssensplanungEinplanung,
  seedPreviewEssensplanungTeilnehmende,
} from '../lib/db-preview-essen-planung';
import { seedPreviewProblemmeldungen } from '../lib/db-preview-problem';
import { seedPreviewGruppenstunden } from '../lib/db-preview-gruppenstunden';
import { seedPreviewLeitende } from '../lib/db-preview-leitende';
import { seedPreviewBelege, seedPreviewBelegeCampflow } from '../lib/db-preview-belege';
import { seedPreviewBlog } from '../lib/db-preview-blog';
import { seedPreviewQuestions } from '../lib/db-preview-faq';
import { seedPreviewAktionDownloads, seedPreviewDownloads } from '../lib/db-preview-downloads';
import { seedPreviewEssensplanungEinkauf } from '../lib/db-preview-essen-einkauf';
import { seedPreviewEssensplanungPackliste } from '../lib/db-preview-essen-packliste';
import { seedPreviewEssensplanungBelege } from '../lib/db-preview-essen-belege';
import { seedPreviewEssensplanungLeitung } from '../lib/db-preview-essen-leitung';
import { seedPreviewInventur } from '../lib/db-preview-inventur';
import { seedPreviewSchnupperanfragen } from '../lib/db-preview-schnupper';
import { seedPreviewPostfach } from '../lib/db-preview-postfach';
import { seedPreviewNewsletter } from '../lib/db-preview-newsletter';
import { seedPreviewEssensplanungKochen } from '../lib/db-preview-essen-kochen';
import { seedPreviewEssensplanungEinkaeufe } from '../lib/db-preview-essen-einkaeufe';
import { createTestData, createTestHelpers } from './nikolaus-testdata';
import { seedPreviewPlans } from '../lib/db-preview-plans';
import { runSeedTracks } from '../lib/preview-seed-runner';

/** Independent domains overlap network waits; dependencies within each track stay ordered. */
export async function seedPreviewData(): Promise<void> {
  await runSeedTracks([
    [
      {
        // The plans use both the bookings and the helpers.
        parallel: [
          [{ name: 'createTestData', run: () => createTestData(false, null) }],
          [{ name: 'createTestHelpers', run: () => createTestHelpers(false, true) }],
        ],
      },
      { name: 'seedPreviewPlans', run: () => seedPreviewPlans() },
    ],
    [
      {
        // Reviews use the final versions of all six content types.
        parallel: [
          [{ name: 'seedPreviewQuestions', run: () => seedPreviewQuestions() }],
          [{ name: 'seedPreviewBlog', run: () => seedPreviewBlog() }],
          [{ name: 'seedPreviewGruppenstunden', run: () => seedPreviewGruppenstunden() }],
          [{ name: 'seedPreviewLeitende', run: () => seedPreviewLeitende() }],
          [
            {
              parallel: [
                [{ name: 'seedPreviewAktionen', run: () => seedPreviewAktionen() }],
                [{ name: 'seedPreviewDownloads', run: () => seedPreviewDownloads() }],
              ],
            },
            { name: 'seedPreviewAktionDownloads', run: () => seedPreviewAktionDownloads() },
          ],
        ],
      },
      { name: 'seedPreviewContentReviews', run: () => seedPreviewContentReviews() },
    ],
    [
      // Both receipt types share the same ID counter.
      { name: 'seedPreviewBelege', run: () => seedPreviewBelege() },
      { name: 'seedPreviewBelegeCampflow', run: () => seedPreviewBelegeCampflow() },
    ],
    // Self-contained steps that alone took 40 s, 28 s and 11 s: each only touches its own
    // schema (`gruppenstunde`, `sammel`, `abstimmung`), so they must not wait for the others
    [{ name: 'seedPreviewAttendance', run: () => seedPreviewAttendance() }],
    [{ name: 'seedPreviewSammel', run: () => seedPreviewSammel() }],
    [{ name: 'seedPreviewAbstimmungen', run: () => seedPreviewAbstimmungen() }],
    [
      { name: 'seedPreviewTasks', run: () => seedPreviewTasks() },
      { name: 'seedPreviewProtokolle', run: () => seedPreviewProtokolle() },
      { name: 'seedPreviewProtokollEditor', run: () => seedPreviewProtokollEditor() },
      { name: 'seedPreviewPersonen', run: () => seedPreviewPersonen() },
      { name: 'seedPreviewAktionenOhneZuschuss', run: () => seedPreviewAktionenOhneZuschuss() },
      { name: 'seedPreviewKeineAktionen', run: () => seedPreviewKeineAktionen() },
      { name: 'seedPreviewStaffFavorites', run: () => seedPreviewStaffFavorites() },
      { name: 'seedPreviewStaffChangelogSeen', run: () => seedPreviewStaffChangelogSeen() },
      { name: 'seedPreviewStaffRecent', run: () => seedPreviewStaffRecent() },
      { name: 'seedPreviewStaffUsage', run: () => seedPreviewStaffUsage() },
      { name: 'seedPreviewStaffSettings', run: () => seedPreviewStaffSettings() },
      { name: 'seedPreviewAbrechnungEingabe', run: () => seedPreviewAbrechnungEingabe() },
      { name: 'seedPreviewProblemmeldungen', run: () => seedPreviewProblemmeldungen() },
      { name: 'seedPreviewInventur', run: () => seedPreviewInventur() },
      { name: 'seedPreviewVerleih', run: () => seedPreviewVerleih() },
      { name: 'seedPreviewSchnupperanfragen', run: () => seedPreviewSchnupperanfragen() },
      { name: 'seedPreviewPostfach', run: () => seedPreviewPostfach() },
      { name: 'seedPreviewNewsletter', run: () => seedPreviewNewsletter() },
    ],
    [
      {
        name: 'seedPreviewReisetagebuch',
        run: async () => {
          await seedPreviewReisetagebuch();
          await seedPreviewReisetagebuchGaeste();
          await seedPreviewReisetagebuchResonanz();
          await seedPreviewReisetagebuchKarte();
          await seedPreviewReisetagebuchAutoren();
          await seedPreviewReisetagebuchUnterwegs();
        },
      },
    ],
    [
      { name: 'seedPreviewEssensplanung', run: () => seedPreviewEssensplanung() },
      { name: 'seedPreviewEssensplanungPlanung', run: () => seedPreviewEssensplanungPlanung() },
      { name: 'seedPreviewEssensplanungGerichte', run: () => seedPreviewEssensplanungGerichte() },
      {
        name: 'seedPreviewEssensplanungEinplanung',
        run: () => seedPreviewEssensplanungEinplanung(),
      },
      {
        name: 'seedPreviewEssensplanungTeilnehmende',
        run: () => seedPreviewEssensplanungTeilnehmende(),
      },
      { name: 'seedPreviewEssensplanungEinkauf', run: () => seedPreviewEssensplanungEinkauf() },
      { name: 'seedPreviewEssensplanungKochen', run: () => seedPreviewEssensplanungKochen() },
      { name: 'seedPreviewEssensplanungEinkaeufe', run: () => seedPreviewEssensplanungEinkaeufe() },
      { name: 'seedPreviewEssensplanungPackliste', run: () => seedPreviewEssensplanungPackliste() },
      { name: 'seedPreviewEssensplanungBelege', run: () => seedPreviewEssensplanungBelege() },
      { name: 'seedPreviewEssensplanungLeitung', run: () => seedPreviewEssensplanungLeitung() },
    ],
  ]);
}
