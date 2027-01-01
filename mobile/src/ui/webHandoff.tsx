import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Linking } from 'nitro-links';
import { View } from 'nitro-ui-renderer';
import { Button, Copy } from './controls';
import { useTheme } from './theme';

export interface WebTarget {
  title: string;
  url: string;
}

interface WebHandoff {
  failed: WebTarget | undefined;
  open: (target: WebTarget) => void;
  dismiss: () => void;
}

/** Übergibt eine Adresse an den Browser. Die App selbst kennt keine Anmeldung. */
export function useWebHandoff(): WebHandoff {
  const [failed, setFailed] = useState<WebTarget>();
  const opening = useRef(false);

  const open = useCallback((target: WebTarget) => {
    async function launch(): Promise<void> {
      // Ein doppeltes Tippen soll keine zwei Browser-Tabs öffnen.
      if (opening.current) return;
      opening.current = true;
      try {
        await Linking.openURL(target.url);
        setFailed(undefined);
      } catch (error: unknown) {
        console.warn('Browser konnte nicht geöffnet werden.', error);
        setFailed(target);
      } finally {
        opening.current = false;
      }
    }
    void launch();
  }, []);

  const dismiss = useCallback(() => setFailed(undefined), []);
  return { failed, open, dismiss };
}

export function HandoffFailure({ handoff }: { handoff: WebHandoff }): ReactNode {
  const theme = useTheme();
  const { failed, open, dismiss } = handoff;
  if (failed === undefined) return null;
  return (
    <View
      layout={{ marginTop: 12, padding: 12, borderWidth: 1 }}
      style={{ background: theme.dangerSoft, borderColor: theme.danger, cornerRadius: 2 }}
    >
      <Copy kind="strong" color="danger">{`„${failed.title}“ konnte nicht geöffnet werden.`}</Copy>
      <Copy marginTop={4}>{`Prüfe, ob ein Browser installiert ist, oder gib die Adresse dort selbst ein: ${failed.url}`}</Copy>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        <Button label="Erneut versuchen" onPress={() => open(failed)} />
        <Button label="Schließen" variant="text" onPress={dismiss} />
      </View>
    </View>
  );
}
