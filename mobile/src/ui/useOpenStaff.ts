import { useCallback, useRef, useState } from 'react';
import { openStaff } from '../modules/openStaff';

export interface StaffTarget {
  title: string;
  /** Relativer Pfad. Ohne Pfad öffnet sich die Übersicht, bei Bedarf über die Anmeldung. */
  path?: string;
}

export interface StaffOpener {
  opening: StaffTarget | undefined;
  failed: StaffTarget | undefined;
  open: (target: StaffTarget) => void;
  dismiss: () => void;
}

export function useOpenStaff(): StaffOpener {
  const [opening, setOpening] = useState<StaffTarget>();
  const [failed, setFailed] = useState<StaffTarget>();
  const busy = useRef(false);

  const open = useCallback((target: StaffTarget) => {
    async function launch(): Promise<void> {
      // Ein doppeltes Tippen soll den Bereich nicht zweimal öffnen.
      if (busy.current) return;
      busy.current = true;
      setOpening(target);
      setFailed(undefined);
      try {
        await openStaff(target.path);
      } catch (error: unknown) {
        console.warn('Leitendenbereich konnte nicht geöffnet werden.', error);
        setFailed(target);
      } finally {
        busy.current = false;
        setOpening(undefined);
      }
    }
    void launch();
  }, []);

  const dismiss = useCallback(() => setFailed(undefined), []);
  return { opening, failed, open, dismiss };
}
