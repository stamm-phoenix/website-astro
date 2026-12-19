import { registerTimer } from '../lib/server/functions/timers';
import { EnvironmentVariable, findEnvironment } from '../../../api/lib/environment';
import { newsletterWeek, runNewsletter } from '../../../api/lib/newsletter';
import { newsletterEntryIds } from '../../../web/src/lib/releases';
import { RELEASES } from '../../../web/src/lib/releaseIndex';
import { CHANGELOG } from '../../../web/src/lib/changelogEntries';

// Only the serving image's release manifest feeds the job. Pre-newsletter releases have no highlights.
registerTimer('newsletter', {
  schedule: '0 */15 16-22 * * 0',
  handler: async () => {
    if (findEnvironment(EnvironmentVariable.NEWSLETTER_ENABLED) !== 'true') return;
    try {
      const now = new Date();
      const week = newsletterWeek(now);
      if (!week) return;
      const [day, version] = (findEnvironment(EnvironmentVariable.NEWSLETTER_CUTOFF) ?? '').split(
        ':'
      );
      const ids = newsletterEntryIds(RELEASES, week === day ? version : undefined);
      await runNewsletter(
        now,
        CHANGELOG.filter((entry) => ids.has(entry.id))
      );
    } catch (error) {
      // The runner logs the message. Keep addresses, SQL and model output private.
      throw new Error('Newsletterversand fehlgeschlagen', { cause: error });
    }
  },
});
