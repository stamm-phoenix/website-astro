import { useEffect, useMemo, useState } from 'react';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import { request } from '../connection/api';
import { visibleGroups } from '../modules/catalog';
import { commonTaskModules } from '../modules/generated/staffCommonTasks';
import { yourStaffModules } from '../modules/generated/staffSearch';
import { useAccount } from '../ui/account';
import { useFavorites } from '../ui/favorites';
import type { StackRoutes } from '../ui/routes';
import { dashboardCards } from './cards';

type Results = Record<string, string[] | null>;

export interface Dashboard {
  personal: ReturnType<typeof yourStaffModules>;
  common: ReturnType<typeof commonTaskModules>;
  cards: ReturnType<typeof dashboardCards>;
  results: Results;
}

/** An unchanged answer keeps the previous value, so a refresh renders only what is new. */
function keep<T>(previous: T, next: T): T {
  return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}

export function useDashboard(): Dashboard {
  const { user } = useAccount();
  const { selected } = useFavorites();
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Root'>>();
  const [results, setResults] = useState<Results>({});
  const [recent, setRecent] = useState<string[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const modules = useMemo(() => visibleGroups(user.roles).flatMap((g) => g.modules), [user.roles]);
  const cards = useMemo(() => dashboardCards(user.name, new Set(modules.map((m) => m.href))), [user.name, modules]);
  // The seasonal role arrives after login and changes no card. It must not load everything again.
  const slugs = cards.map(({ slug }) => slug).join();

  useEffect(() => {
    let active = true;
    const running = new Set<string>();
    const queued = new Map<string, () => Promise<void>>();

    // One request per source. A focus during a slow one shows its answer and then reads once more,
    // because the person may have changed something in the meantime.
    function run(key: string, load: () => Promise<void>): void {
      if (running.has(key)) {
        queued.set(key, load);
        return;
      }
      running.add(key);
      void load().catch(() => undefined).then(() => {
        running.delete(key);
        const next = queued.get(key);
        queued.delete(key);
        if (active && next) run(key, next);
      });
    }

    function refresh(): void {
      const visible = new Set(slugs.split(',').map((slug) => '/leitendenbereich/' + slug));
      for (const { slug, load } of dashboardCards(user.name, visible)) {
        run(slug, async () => {
          const lines = await load().catch(() => null);
          if (active) setResults((previous) => keep(previous, { ...previous, [slug]: lines }));
        });
      }
      run('zuletzt', async () => {
        const data = await request<{ modules: string[] }>('/api/intern/zuletzt');
        if (active) setRecent((previous) => keep(previous, data.modules));
      });
      run('haeufig', async () => {
        const data = await request<{ counts: Record<string, number> }>('/api/intern/haeufig');
        if (active) setCounts((previous) => keep(previous, data.counts));
      });
    }

    if (navigation.isFocused()) refresh();
    const unsubscribe = navigation.addListener('focus', refresh);
    return () => { active = false; unsubscribe(); };
  }, [navigation, user.name, slugs]);

  const personal = yourStaffModules(selected, recent, modules, Math.max(8, selected.length));
  return { personal, common: commonTaskModules(modules, counts, personal.map((m) => m.href)), cards, results };
}
