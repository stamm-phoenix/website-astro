import server from '../modules/generated/server.json';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import type { Session } from './account';
import { useAppearanceLabel } from './AppearanceScreen';
import { Button, Column, Copy, ErrorNotice } from './controls';
import { useDesign } from './design';
import { Hero } from './Hero';
import { useTheme } from './theme';

export interface LoginScreenProps extends Pick<Session, 'phase' | 'error' | 'signIn' | 'cancel'> {
  /** Öffnet die Wahl der Gestaltung. Fehlt auf iOS. */
  openAppearance?: () => void;
}

function OpeningLogin(): ReactNode {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return <Copy color="muted">Anmeldeseite wird geöffnet …</Copy>;
  return (
    <Copy color="muted">
      {server.pr
        ? 'Wir warten auf den Testserver. Nach einer Pause kann der Start bis zu 90 Sekunden dauern.'
        : 'Die Verbindung zum Anmeldedienst dauert länger als üblich …'}
    </Copy>
  );
}

function AppearanceLink({ open }: { open: () => void }): ReactNode {
  const label = useAppearanceLabel();
  return (
    <View layout={{ marginTop: 8, alignItems: 'center' }}>
      <Button label={`Darstellung: ${label}`} variant="text" onPress={open} />
    </View>
  );
}

export function LoginScreen({ phase, error, signIn, cancel, openAppearance }: LoginScreenProps): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            flexGrow: 1,
            paddingTop: 12,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left + design.gutter,
            paddingRight: insets.right + design.gutter,
          }}
        >
          <Column fill>
            {phase !== 'idle' || error ? (
              <View layout={{ flexGrow: 1, justifyContent: 'center', gap: 16, paddingVertical: 24 }}>
                <Copy kind="title">Microsoft-Anmeldung</Copy>
                {error ? (
                  <View layout={{ gap: 16 }}>
                    <ErrorNotice message={error} />
                    <Button label="Erneut versuchen" onPress={signIn} />
                  </View>
                ) : phase === 'exchange' ? (
                  <Copy color="muted">Dein Zugang wird geprüft …</Copy>
                ) : <OpeningLogin />}
                <Button label={error ? 'Zurück' : 'Abbrechen'} variant="text" onPress={cancel} />
              </View>
            ) : (
              <>
                <Hero fill>
                  <View layout={{ gap: 14 }}>
                    {!!server.pr && (
                      <Text textAlign="center" fontSize={15} color={theme.onHeroMuted} iosRenderer="label">
                        {`Testversion · PR #${server.pr}`}
                      </Text>
                    )}
                    <Button label="Mit Microsoft anmelden" variant="hero" onPress={signIn} />
                  </View>
                </Hero>
                {openAppearance !== undefined && <AppearanceLink open={openAppearance} />}
              </>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
