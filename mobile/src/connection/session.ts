import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoenixLogin } from 'app-phoenixlogin';
import { bindSession, request } from './api';
import { authenticate, callbackUrl, isLoginRequest, loginCode, staffUser, warmPreview, type Identity, type Login, type User } from './login';

interface Session {
  user: User | null;
  busy: boolean;
  phase: 'idle' | 'start' | 'exchange';
  error: string | null;
  signIn: () => void;
  cancel: () => void;
  signOut: () => void;
}

export function useSession(): Session {
  const [user, setUser] = useState<User | null>(null);
  const [phase, setPhase] = useState<Session['phase']>('idle');
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef(0);
  const active = useRef(false);

  const reset = useCallback((message: string | null) => {
    attempt.current++;
    active.current = false;
    bindSession(null, null);
    setPhase('idle');
    setUser(null);
    setError(message);
  }, []);
  const cancel = useCallback(() => reset(null), [reset]);

  useEffect(() => {
    void warmPreview();
    return () => {
      attempt.current++;
      active.current = false;
      bindSession(null, null);
    };
  }, []);

  async function signIn(): Promise<void> {
    if (active.current) return;
    active.current = true;
    const current = ++attempt.current;
    setError(null);
    setPhase('start');
    let step: 'start' | 'page' | 'exchange' = 'start';
    try {
      const login = await authenticate<Login>('start', {});
      if (current !== attempt.current) return;
      if (!isLoginRequest(login)) throw new Error();
      step = 'page';
      const link = await new PhoenixLogin().signIn(login.url, callbackUrl);
      if (current !== attempt.current) return;
      if (!link) return reset(null);
      const code = loginCode(link, login.state);
      if (!code) return reset('Die Anmeldung wurde abgebrochen.');
      step = 'exchange';
      setPhase('exchange');
      const { session } = await authenticate<{ session: string }>('exchange', {
        code, state: login.state, verifier: login.verifier,
      });
      if (current !== attempt.current) return;
      if (!session) throw new Error();
      bindSession(session, () => reset('Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.'), login.editorId);
      const person = staffUser(await request<Identity>('/.auth/me'));
      if (current !== attempt.current) return;
      setUser(person);
      setPhase('idle');
      void request<{ staffActive: boolean }>('/api/intern/nikolaus/status').then((status) => {
        if (current === attempt.current && status.staffActive) {
          setUser({ ...person, roles: [...person.roles, 'nikolaus-active'] });
        }
      }).catch(() => { /* Keep seasonal modules hidden when unavailable. */ });
    } catch {
      if (current !== attempt.current) return;
      const message = {
        start: 'Der Anmeldedienst ist gerade nicht erreichbar. Prüfe deine Internetverbindung.',
        page: 'Die Anmeldeseite von Microsoft konnte nicht geladen werden.',
        exchange: 'Die Anmeldung ist fehlgeschlagen. Prüfe dein Konto und versuche es erneut.',
      };
      reset(message[step]);
    }
  }

  return { user, busy: phase !== 'idle', phase, error, signIn, signOut: cancel, cancel };
}
