import { createContext, useContext } from 'react';
import type { useSession } from '../connection/session';

export type Session = ReturnType<typeof useSession>;

/** Die Sitzung hinter der Anmeldung, also immer mit Konto. */
export type Account = Pick<Session, 'busy' | 'error' | 'signOut'> & {
  user: NonNullable<Session['user']>;
};

export const AccountContext = createContext<Account | null>(null);

export function useAccount(): Account {
  const account = useContext(AccountContext);
  if (account === null) throw new Error('Dieser Bildschirm braucht ein angemeldetes Konto.');
  return account;
}
