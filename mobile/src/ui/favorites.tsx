import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWindowScene } from 'nitro-ui-renderer';
import { request } from '../connection/api';
import { favoriteChoices, normalizeFavorites, quickLinks, type Shortcut } from '../modules/favorites';
import type { StaffLink } from '../modules/catalog';
import { useAccount } from './account';

interface Favorites {
  selected: string[];
  choices: StaffLink[];
  tabs: Shortcut[];
  status: 'loading' | 'ready' | 'saving' | 'error';
  reload: () => void;
  toggle: (url: string) => void;
}

const Context = createContext<Favorites | null>(null);
const endpoint = '/api/intern/favoriten';

function choose(paths: readonly string[], url: string, on: boolean): string[] {
  return normalizeFavorites(on ? [...paths, url] : paths.filter((path) => path !== url));
}

export function useFavorites(): Favorites {
  const value = useContext(Context);
  if (!value) throw new Error('Favoriten brauchen ein angemeldetes Konto.');
  return value;
}

export function FavoritesProvider({ children }: { children: ReactNode }): ReactNode {
  const { roles } = useAccount().user;
  const scene = useWindowScene();
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<Favorites['status']>('loading');
  const choices = useMemo(() => favoriteChoices(roles), [roles]);
  const tabs = useMemo(() => quickLinks(selected, roles), [selected, roles]);
  const operation = useRef<'read' | 'write' | null>(null);
  const pending = useRef<string[] | null>(null);
  const confirmed = useRef<string[]>([]);
  /** Taps during a background read. They apply to its answer, never to an older selection. */
  const waiting = useRef(new Map<string, boolean>());

  // An unchanged selection keeps its identity, so the tabs and every list keep theirs.
  const show = useCallback((next: string[]) => {
    setSelected((previous) => (previous.join() === next.join() ? previous : next));
  }, []);

  const save = useCallback(async (next: string[]) => {
    pending.current = next;
    if (operation.current === 'write') return;
    operation.current = 'write';
    setStatus('saving');
    try {
      // Only one PUT at a time. Further taps replace the next complete selection.
      while (pending.current) {
        const modules: string[] = pending.current;
        await request<void>(endpoint, { method: 'PUT', body: { modules } });
        confirmed.current = modules;
        if (pending.current === modules) pending.current = null;
      }
      setStatus('ready');
    } catch {
      pending.current = null;
      show(confirmed.current);
      setStatus('error');
    } finally {
      operation.current = null;
    }
  }, [show]);

  const reload = useCallback(async () => {
    if (operation.current) return;
    operation.current = 'read';
    // Returning to the app refreshes a loaded selection without a loading state.
    setStatus((previous) => (previous === 'ready' ? previous : 'loading'));
    try {
      const { modules } = await request<{ modules: string[] | null }>(endpoint);
      confirmed.current = normalizeFavorites(modules ?? []);
    } catch {
      waiting.current.clear();
      show(confirmed.current);
      setStatus('error');
      operation.current = null;
      return;
    }
    operation.current = null;
    const taps = [...waiting.current];
    waiting.current.clear();
    const next = taps.reduce((paths, [url, on]) => choose(paths, url, on), confirmed.current);
    show(next);
    if (taps.length) await save(next);
    else setStatus('ready');
  }, [save, show]);

  useEffect(() => {
    const taps = waiting.current;
    void reload();
    const listener = scene.addOnActivationStateChangedListener((state) => {
      if (state === 'foreground-active') void reload();
    });
    return () => {
      pending.current = null;
      taps.clear();
      listener.remove();
    };
  }, [scene, reload]);

  function toggle(url: string): void {
    if (status === 'loading' || status === 'error') return;
    if (!choices.some((link) => link.url === url)) return;
    if (operation.current === 'read') {
      const on = !(waiting.current.get(url) ?? selected.includes(url));
      waiting.current.set(url, on);
      setSelected((previous) => choose(previous, url, on));
      return;
    }
    const before = pending.current ?? selected;
    const next = choose(before, url, !before.includes(url));
    setSelected(next);
    void save(next);
  }

  return <Context.Provider value={{ selected, choices, tabs, status, reload, toggle }}>{children}</Context.Provider>;
}
