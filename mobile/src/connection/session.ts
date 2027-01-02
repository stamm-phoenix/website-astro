import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoenixLogin } from 'app-phoenixlogin';
import { preloadFeatures } from '../features/modules';
import { bindSession, request } from './api';
import {
  authenticate, callbackUrl, isLoginRequest, loginCode, prepareLogin, staffUser, takeLogin, warmPreview,
  type Identity, type User,
} from './login';

interface Session {
  user: User | null;
  busy: boolean;
  phase: 'idle' | 'start' | 'exchange';
  error: string | null;
  signIn: () => void;
  cancel: () => void;
  signOut: () => void;
}

function withNikolaus(user: User): User {
  return { ...user, roles: [...user.roles, 'nikolaus-active'] };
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
    prepareLogin();
  }, []);
  const cancel = useCallback(() => reset(null), [reset]);

  useEffect(() => {
    let mounted = true;
    void warmPreview().then(() => {
      // A tap during the wait has already fetched its own login.
      if (mounted && !active.current) prepareLogin();
    });
    return () => {
      mounted = false;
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
      const login = await takeLogin();
      if (current !== attempt.current) return;
      if (!isLoginRequest(login)) throw new Error();
      step = 'page';
      const page = new PhoenixLogin().signIn(login.url, callbackUrl);
      // The password takes longer than evaluating all areas, so none of them has to be loaded on opening.
      preloadFeatures();
      const link = await page;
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
      // Both requests only need the session. Waiting for the account first would show seasonal
      // modules late and make the overview load everything twice.
      let seasonal = false;
      void request<{ staffActive: boolean }>('/api/intern/nikolaus/status').then((status) => {
        if (current !== attempt.current || !status.staffActive) return;
        seasonal = true;
        setUser((known) => known && withNikolaus(known));
      }).catch(() => { /* Keep seasonal modules hidden when unavailable. */ });
      const person = staffUser(await request<Identity>('/.auth/me'));
      if (current !== attempt.current) return;
      setUser(seasonal ? withNikolaus(person) : person);
      setPhase('idle');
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
