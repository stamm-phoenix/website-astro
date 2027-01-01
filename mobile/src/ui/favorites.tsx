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

  const reload = useCallback(async () => {
    if (operation.current) return;
    operation.current = 'read';
    setStatus('loading');
    try {
      const { modules } = await request<{ modules: string[] | null }>(endpoint);
      setSelected(normalizeFavorites(modules ?? []));
      setStatus('ready');
    } catch {
      setStatus('error');
    } finally {
      operation.current = null;
    }
  }, []);

  useEffect(() => {
    void reload();
    const listener = scene.addOnActivationStateChangedListener((state) => {
      if (state === 'foreground-active') void reload();
    });
    return () => {
      pending.current = null;
      listener.remove();
    };
  }, [scene, reload]);

  async function toggle(url: string): Promise<void> {
    if (status === 'loading' || status === 'error' || operation.current === 'read') return;
    if (!choices.some((link) => link.url === url)) return;
    const before = pending.current ?? selected;
    const next = before.includes(url) ? before.filter((item) => item !== url) : [...before, url];
    pending.current = normalizeFavorites(next);
    setSelected(pending.current);
    if (operation.current === 'write') return;
    operation.current = 'write';
    setStatus('saving');
    let confirmed = selected;
    try {
      // Only one PUT at a time. Further taps replace the next complete selection.
      while (pending.current) {
        const modules: string[] = pending.current;
        await request<void>(endpoint, { method: 'PUT', body: { modules } });
        confirmed = modules;
        if (pending.current === modules) pending.current = null;
      }
      setStatus('ready');
    } catch {
      pending.current = null;
      setSelected(confirmed);
      setStatus('error');
    } finally {
      operation.current = null;
    }
  }

  return <Context.Provider value={{ selected, choices, tabs, status, reload, toggle }}>{children}</Context.Provider>;
}
