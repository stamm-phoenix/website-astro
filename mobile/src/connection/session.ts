import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowScene } from 'nitro-ui-renderer';
import { Linking } from 'nitro-links';
import { bindSession, request } from './api';
import { authenticate, loginCode, staffUser, type Identity, type Login, type User } from './login';

interface Session {
  user: User | null;
  busy: boolean;
  error: string | null;
  signIn: () => void;
  cancel: () => void;
  signOut: () => void;
}

export function useSession(): Session {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scene = useWindowScene();
  const attempt = useRef(0);
  const pending = useRef<Login | null>(null);
  const active = useRef(false);

  const reset = useCallback((message: string | null) => {
    attempt.current++;
    pending.current = null;
    active.current = false;
    bindSession(null, null);
    setBusy(false);
    setUser(null);
    setError(message);
  }, []);
  const cancel = useCallback(() => reset(null), [reset]);

  useEffect(() => {
    async function receive(link: string): Promise<void> {
      const login = pending.current;
      if (!login) return;
      const code = loginCode(link, login.state);
      if (code === null) return;
      pending.current = null;
      if (!code) return reset('Die Anmeldung wurde abgebrochen.');
      const current = attempt.current;
      try {
        const { session } = await authenticate<{ session: string }>('exchange', {
          code, state: login.state, verifier: login.verifier,
        });
        if (current !== attempt.current) return;
        if (!session) throw new Error();
        bindSession(session, () => reset('Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.'), login.editorId);
        const person = staffUser(await request<Identity>('/.auth/me'));
        if (current !== attempt.current) return;
        setUser(person);
        setBusy(false);
        void request<{ staffActive: boolean }>('/api/intern/nikolaus/status').then((status) => {
          if (current === attempt.current && status.staffActive) {
            setUser({ ...person, roles: [...person.roles, 'nikolaus-active'] });
          }
        }).catch(() => { /* Keep seasonal modules hidden when unavailable. */ });
      } catch {
        if (current === attempt.current) reset('Die Anmeldung ist fehlgeschlagen. Prüfe dein Konto und versuche es erneut.');
      }
    }
    const listener = scene.addOnOpenURLListener((link) => { void receive(link); });
    return () => {
      listener.remove();
      attempt.current++;
      pending.current = null;
      active.current = false;
      bindSession(null, null);
    };
  }, [scene, reset]);

  async function signIn(): Promise<void> {
    if (active.current) return;
    active.current = true;
    const current = ++attempt.current;
    setError(null);
    setBusy(true);
    try {
      const login = await authenticate<Login>('start', {});
      if (current !== attempt.current) return;
      if (!login.state || !login.verifier || !login.url.startsWith('https://login.microsoftonline.com/')) {
        throw new Error();
      }
      pending.current = login;
      await Linking.openURL(login.url);
    } catch {
      if (current === attempt.current) reset('Die Anmeldung ist gerade nicht verfügbar. Versuche es später erneut.');
    }
  }

  return { user, busy, error, signIn, signOut: cancel, cancel };
}
